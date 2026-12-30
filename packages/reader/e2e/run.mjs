// The reader's offline browser checks (stage 2's exit): the harness page built with the reader's own plugin, served on the
// loopback with the fixtures' objects, in Chromium behind a route table that answers our server's origin and the stand-in of
// arXiv's and refuses any other request (a violation fails the run). Each check prints one line; the run exits 1 if any fails.
//
//   node packages/reader/e2e/run.mjs [--only=<part of a name>|…] [--skip=<part of a name>|…] [--browser=chromium|webkit|firefox]
//   (--only runs only the checks whose names hold one of its parts, --skip all but those; a part that names no check fails the
//   run: hosted CI runs the harness as two jobs by one word, --only and --skip of it, lab/release-check/gates.mjs HARNESS_TABLES)
//   AXT_PAPER=<dir with arxiv.pdf> runs the stack's checks on that paper too (a lab paper, read in place, never copied)
//   AXT_LINK=<latency ms>,<KB/s> shapes every page's link in Chromium (the first laid page's measurements: the slices of a CJK
//   target are its last wait); AXT_DELTA_MS the pace of a corpus paper's rows arriving (one delta of DELTAS a step, 1000 ms)
//   AXT_GROUP_PAGES=<id>:<page>,… the corpus pages I2 turns each group off on (the release check's twelve, gates.mjs
//   GROUP_PAGES): a paper of them not among AXT_LAB_FIXTURES is read for I2 alone
//   --seed=<fault> runs the harness with a fault of its own, on content of our own, that a check of the invariants must find:
//   i2-left (s1-columns' layer served with a show of axt:1.1.t moved out of its group: turned off, the group leaves that mark
//   drawn), i2-neighbour (… with the first line of the paragraph after the heading put inside the heading's text group: turned
//   off, it hides a neighbour's ink), i7-unlit and i7-wide (I7's own copy of a committed page: a member's last lit box dropped,
//   its first widened by 2 pt), i8-reverse (the reading's items reversed before the judge), digest-unheld
//   (the storage check's range reader never given the head's digests)
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { deflateSync, inflateSync } from 'node:zlib'
import { chunkDigests, toggleKind, write } from '@readarxiv/format'
import { build } from 'vite'
import { kindShown } from '../src/compose/classes.ts'
import { RETRY_MS } from '../src/session/client.ts'
import { createContents, plainOf } from '../src/session/contents.ts'
import { BACKOFF_MS, backoff } from '../src/session/machine.ts'
import { pdf } from '../tests/export/pdf-build.ts'
import { judgePunct, measurePunct, PUNCT_TARGETS, punctRows } from './punct.mjs'
import { answerBytes, startServer } from './server.mjs'
import { bundleOf as readBundle, membersOfParts, orderOf, pdfjsNode, readingOf } from './text-order.mjs'

const HERE = dirname(fileURLToPath(import.meta.url))
const REPO = join(HERE, '../../..')
const argOf = (n) => process.argv.find((a) => a.startsWith(`--${n}=`))?.slice(n.length + 3) ?? null
const only = argOf('only')?.split('|') ?? null
const skip = argOf('skip')?.split('|') ?? null
/** each part of --only and --skip, and how many checks' names hold it */
const named = new Map([...(only ?? []), ...(skip ?? [])].map((p) => [p, 0]))
const browserName = argOf('browser') ?? 'chromium'
const SEEDS = ['i2-left', 'i2-neighbour', 'i7-unlit', 'i7-wide', 'i8-reverse', 'digest-unheld']
const SEED = argOf('seed')
if (SEED && !SEEDS.includes(SEED)) {
  console.log(`FAIL seed: ${SEED} is none of ${SEEDS.join(', ')}`)
  process.exit(2)
}
if (SEED) console.log(`seeded: ${SEED} (a fault of the harness's own; the checks it reaches are to fail)`)
const RESOLVER_WALL = '--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1, EXCLUDE localhost'

await build({ configFile: join(HERE, 'vite.config.ts'), logLevel: 'warn' })

const sample = join(REPO, 'tests/fixtures/pdf/sample-1/sample-1.pdf')
const papers = { '2600.00001v1': sample }
if (process.env.AXT_PAPER) papers.lab = join(process.env.AXT_PAPER, 'arxiv.pdf')
const objects = new Map(Object.entries(papers).map(([id, f]) => [`/api/v2/o/arxiv/${id.replace('.', '_')}.pdf`, f]))
// the fixtures (packages/reader/e2e/fixtures: ours; AXT_LAB_FIXTURES=<id>,… : corpus papers read in place from lab-data, each
// laid with a bundle and the rows that belong to it): with AXT_L1_BUNDLES and AXT_LAB_ROWS, a corpus run's bundles and that
// run's rows of them (the release check's prepare and its reader gate's rows step: `<id>-zh.json`, the chain's results over the
// bundle's units, no translator asked); without the two (the harness run by hand), lane L1's bundle and the baseline's dump of
// today's reader over it (the dump was made over that bundle: its units are the bundle's). Bundles are never given without their
// rows: AXT_L1_BUNDLES alone is refused, and a paper the run's rows do not hold, or whose rows leave a unit of its bundle without
// a row or name units it does not hold, stops the harness before any check (no rows of this run for it; rows of another run):
// never laid from another run's data in their place. Each one's A, its bundle's objects under our server's paths, its dumps
// and rows
const FIX = join(HERE, 'fixtures')
// (the lab-data directory: AXT_LAB_DATA, no default; only the corpus fixtures read it, and they stop without it)
const LAB = process.env.AXT_LAB_DATA ? join(process.env.AXT_LAB_DATA, 'refactor-2026-11') : null
const L1_BUNDLES = LAB && join(LAB, 'lanes/L1-out4/bundles')
const RUN_BUNDLES = process.env.AXT_L1_BUNDLES ?? null
const RUN_ROWS = process.env.AXT_LAB_ROWS ?? null
if (RUN_BUNDLES && !RUN_ROWS) {
  console.log(
    `FAIL fixtures: AXT_L1_BUNDLES (${RUN_BUNDLES}) without AXT_LAB_ROWS: bundles without their rows (the same run's rows step)`,
  )
  process.exit(1)
}
if (RUN_ROWS && !RUN_BUNDLES) {
  console.log(
    `FAIL fixtures: AXT_LAB_ROWS (${RUN_ROWS}) without AXT_L1_BUNDLES: rows without the bundles they were made over`,
  )
  process.exit(1)
}
const fixtures = {}
for (const name of readdirSync(FIX)) {
  const d = join(FIX, name)
  if (!existsSync(join(d, 'arxiv.pdf'))) continue
  fixtures[name] = { pdf: join(d, 'arxiv.pdf'), bundle: join(d, 'bundle'), files: d, dumps: {}, rows: {} }
}
/** a corpus paper's rows of a run: the run's results (`<id>-zh.json`: { pair, lang, identity, results }), each a translate
 *  package's Result by unit id, in the order the run asked them, the parts' reading order page by page (the order its rows
 *  come in while it runs, which the deltas give: in the head's Units' order the units born on A come last, and 2307.16209v1's
 *  page 1, five of them, waited for the last delta); and whether they belong to the bundle: every unit the run asks a
 *  translator for (a member of a part that states no reason against it, of a unit the paper does not keep: the rows tool's and
 *  the product's set) has a row, and no row names a unit the bundle does not hold */
function runRowsOf(bundle, file) {
  const head = JSON.parse(readFileSync(join(bundle, 'head.json'), 'utf8'))
  const units = head.units.flatMap((u) => JSON.parse(readFileSync(join(bundle, `${u}.units`), 'utf8')).units)
  const byId = new Map(units.map((u) => [u.id, u]))
  const asked = new Set()
  for (const d of head.parts)
    if (d)
      for (const flow of JSON.parse(readFileSync(join(bundle, `${d}.part`), 'utf8')).flows)
        for (const m of flow)
          if (typeof m.text === 'string' && !m.why && byId.has(m.text) && !byId.get(m.text).kept) asked.add(m.text)
  const { identity, results } = JSON.parse(readFileSync(file, 'utf8'))
  const got = new Map(results.map((r) => [r.id, r]))
  const missing = [...asked].filter((id) => !got.has(id)).length
  const extra = [...got.keys()].filter((id) => !byId.has(id)).length
  return { identity, asked: asked.size, missing, extra, byId, rows: { format: 1, rows: [...got.values()] } }
}
const notBelonging = []
const labFixtures = (process.env.AXT_LAB_FIXTURES ?? '').split(',').filter(Boolean)
/** I2's corpus pages (AXT_GROUP_PAGES): [paper, page]; a paper not among the lab fixtures read for I2 alone (`groupsOnly`) */
const groupPages = (process.env.AXT_GROUP_PAGES ?? '')
  .split(',')
  .filter(Boolean)
  .map((x) => {
    const m = /^(.+):(\d+)$/.exec(x)
    if (!m) throw new Error(`AXT_GROUP_PAGES: ${x} is not <id>:<page>`)
    return [m[1], Number(m[2])]
  })
const groupOnly = [...new Set(groupPages.map(([id]) => id))].filter((id) => !labFixtures.includes(id))
if ((labFixtures.length > 0 || groupPages.length > 0) && !LAB) {
  console.log(
    'FAIL fixtures: AXT_LAB_FIXTURES or AXT_GROUP_PAGES without AXT_LAB_DATA: set it to the lab-data directory the papers are read from',
  )
  process.exit(1)
}
for (const id of [...labFixtures, ...groupOnly]) {
  const papersJson = JSON.parse(readFileSync(join(LAB, 'baseline/corpora/papers.json'), 'utf8'))
  const p = papersJson.papers.find((x) => x.id === id)
  if (!p) throw new Error(`no corpus paper ${id}`)
  const runFile = RUN_ROWS ? join(RUN_ROWS, `${id}-zh.json`) : null
  // (a run's rows given and this paper's not among them: refused, never laid from another run's data in their place)
  if (runFile && !existsSync(runFile)) {
    notBelonging.push(`no rows of this run for ${id}: expected ${runFile}`)
    continue
  }
  const run = runFile ? runRowsOf(join(RUN_BUNDLES, id), runFile) : null
  fixtures[id] = {
    pdf: join(p.dir, 'arxiv.pdf'),
    bundle: run ? join(RUN_BUNDLES, id) : join(L1_BUNDLES, id),
    files: join(LAB, 'baseline/reader'),
    dumps: { zh: `${id}-zh.reader.json` },
    rows: { zh: null },
    // (the rows served: the run's (their object), else the dump's (rowsOfDump))
    runRows: run ? { zh: run.rows } : null,
    face: 'cjk',
    groupsOnly: groupOnly.includes(id),
  }
  if (run && (run.missing || run.extra))
    notBelonging.push(
      `${id}: rows do not belong to these bundles: ${run.missing} of ${run.asked} units without a row${run.extra ? `, ${run.extra} rows of units they do not hold` : ''} (rows ${runFile}, bundles ${RUN_BUNDLES})`,
    )
  // (the checks that paint today's dump over the parts (convert.ts pagesOf) join its units to the bundle's by id: on a run's
  // bundle, the units the run cut otherwise are not painted; said, so that their reach is read)
  const dumpIds = run
    ? new Set(
        JSON.parse(readFileSync(join(LAB, 'baseline/reader', `${id}-zh.reader.json`), 'utf8')).units.map((u) => u.id),
      )
    : null
  console.log(
    run
      ? `fixture ${id}: this run's bundle and its rows (${RUN_BUNDLES}, ${runFile}: chain ${run.identity}, ${run.asked} units asked, ${run.rows.rows.length} rows); today's dump joins ${[...dumpIds].filter((u) => run.byId.has(u)).length} of its ${dumpIds.size} units`
      : `fixture ${id}: lane L1's bundle and today's dump (no run given)`,
  )
}
if (notBelonging.length) {
  console.log(`FAIL fixtures: ${notBelonging.join('; ')}`)
  process.exit(1)
}
/** the fixtures walked for the gestures alone: a long paper whose pages repeat one layout the other papers hold (make.mjs
 *  `s7-long`), there for its scroll range (the pinch's rows, §6.8) */
const GESTURES_ONLY = new Set(['s7-long'])
/** the fixtures the checks walk: every one but a paper read for I2 alone or for the gestures */
const checkedNames = Object.keys(fixtures).filter((n) => !fixtures[n].groupsOnly && !GESTURES_ONLY.has(n))
const indexOf = {}
/** the stand-in of our server's v2 routes: each paper's document; a scenario a check sets (`modes[seg]`): 'not-opened' (a 404
 *  until the open, then preparing for `prepareMs`, then the document), 'stale' (a layer of another build and no run of the
 *  target until the open, then that layer while the paper is prepared again for `prepareMs`, then a newer catalog with the
 *  target's rows), else the document at once; and every ask, logged */
const docs = {},
  rowsObjects = new Map(),
  modes = {},
  v2log = []
/** each fixture's citation file (its `cites.json`, link previews phase 2: PDF-READER §20.8), by seg, at its object path; named
 *  in a paper's document only while a check has its seg in `citing` (every other check reads phase 1's cards) */
const citesRefOf = {},
  citing = new Set()
const withCites = (d) =>
  d && citing.has(d.pv) && citesRefOf[d.pv] ? { ...d, layer: { ...d.layer, cites: citesRefOf[d.pv] } } : d
/** each corpus paper's rows in DELTAS objects (`modes[seg]` 'deltas') */
const DELTAS = 10
const deltasOf = {}
/** each paper's twin head: its head's bytes and a newline, another catalog digest over the same layer (a scenario's newer
 *  catalog, `recatalog`), its object by path; and its layer made again (`stale`'s new build): a head whose parts are its own,
 *  each part without its last flow (a page laid from it lays one member fewer than one laid from the part before) */
const twins = {},
  rebuilt = {},
  twinObjects = new Map()
/** each paper's bundle and its head's parts, for its layer made again in a directory of its own (`moved`) */
const bundleOf = {},
  partsOfHead = {}
for (const [name, f] of Object.entries(fixtures)) {
  const head = JSON.parse(readFileSync(join(f.bundle, 'head.json'), 'utf8'))
  const seg = `${head.paper.id.replace('.', '_')}v${head.paper.version}`
  // (each fixture its own paper: the stand-in routes a paper's original and objects by its id, so two fixtures of one id
  // would be served each other's bytes)
  const twin = Object.entries(indexOf).find(([, x]) => x.seg === seg)
  if (twin)
    throw new Error(`fixtures ${twin[0]} and ${name} state the same paper ${seg}: give each its own id (make.mjs)`)
  objects.set(`/api/v2/o/arxiv/${seg}.pdf`, f.pdf)
  for (const file of readdirSync(f.bundle))
    if (/^[0-9a-f]{64}\./.test(file)) objects.set(`/api/v2/o/p/${seg}/fx/${file.split('.')[0]}`, join(f.bundle, file))
  const headDigest = readdirSync(f.bundle)
    .find((x) => x.endsWith('.head'))
    .split('.')[0]
  {
    const bytes = Buffer.concat([readFileSync(join(f.bundle, `${headDigest}.head`)), Buffer.from('\n')])
    const sha256 = createHash('sha256').update(bytes).digest('hex')
    twins[seg] = { path: `p/${seg}/fx/${sha256}`, sha256, bytes: bytes.length }
    twinObjects.set(`/api/v2/o/p/${seg}/fx/${sha256}`, bytes)
  }
  {
    const object = (b) => {
      const sha256 = createHash('sha256').update(b).digest('hex')
      twinObjects.set(`/api/v2/o/p/${seg}/fx/${sha256}`, b)
      return { path: `p/${seg}/fx/${sha256}`, sha256, bytes: b.length }
    }
    const h = JSON.parse(readFileSync(join(f.bundle, `${headDigest}.head`), 'utf8'))
    bundleOf[seg] = f.bundle
    partsOfHead[seg] = h.parts.filter(Boolean)
    const members = {}
    const parts = h.parts.map((d) => {
      if (!d) return d
      const part = JSON.parse(readFileSync(join(f.bundle, `${d}.part`), 'utf8'))
      const flows = part.flows.length > 1 ? part.flows.slice(0, -1) : part.flows
      members[part.page] = flows.flat().length
      return object(Buffer.from(JSON.stringify({ ...part, flows }))).sha256
    })
    rebuilt[seg] = {
      catalog: object(Buffer.from(JSON.stringify({ ...h, parts }))),
      parts: parts.filter(Boolean),
      members,
    }
  }
  indexOf[name] = {
    paper: `${head.paper.id}v${head.paper.version}`,
    seg,
    original: `/api/v2/o/arxiv/${seg}.pdf`,
    objects: `/api/v2/o/p/${seg}/fx/`,
    head: headDigest,
    dumps: f.dumps,
    rows: f.rows,
    face: f.face ?? null,
  }
  // our server's document of the paper (L5's PaperDoc): its layer the bundle, the target's rows the fixture's rows as one object
  const files = readdirSync(f.bundle)
  const refOf = (digest) => {
    const file = files.find((x) => x.startsWith(`${digest}.`))
    return { path: `p/${seg}/fx/${digest}`, sha256: digest, bytes: statSync(join(f.bundle, file)).size }
  }
  // (the source's units, as a prepare hands them out before its marked compile (the engine's prepare.ts `units`), named by our
  // server's document ahead of the objects the head names, in `prepare.units` and `layer.units` alike: every Units object the
  // prepare told. The same units under the same ids in an object of other bytes, since the bundle's units hold what the source
  // does not state (the units located and born on A, the names' variants); here, the head's units less their last that is no
  // heading. A reader that took the document's list for the layer's listed every heading of the contents twice and counted every
  // unit twice: staging, round RB1, 2026-11-13, 2608.25210v2's 25 headings as 50 entries)
  const sourceRef = (() => {
    const all = head.units.flatMap((u) => JSON.parse(readFileSync(join(f.bundle, `${u}.units`), 'utf8')).units)
    const last = all.findLastIndex((u) => u.kind !== 'heading')
    const b = Buffer.from(JSON.stringify({ format: 1, units: all.filter((_, i) => i !== last) }))
    const sha256 = createHash('sha256').update(b).digest('hex')
    twinObjects.set(`/api/v2/o/p/${seg}/fx/${sha256}`, b)
    return { path: `p/${seg}/fx/${sha256}`, sha256, bytes: b.length }
  })()
  indexOf[name].source = sourceRef.sha256
  if (existsSync(join(f.files, 'cites.json'))) {
    const b = readFileSync(join(f.files, 'cites.json'))
    const sha256 = createHash('sha256').update(b).digest('hex')
    citesRefOf[seg] = { path: `p/${seg}/fx/${sha256}`, sha256, bytes: b.length }
    objects.set(`/api/v2/o/p/${seg}/fx/${sha256}`, join(f.files, 'cites.json'))
  }
  const targets = {}
  const sources = Object.keys(f.dumps).length ? Object.keys(f.dumps).map((t) => [t, null]) : [['de', 'de.rows.json']]
  for (const [t, rf] of sources) {
    const bytes = rf ? readFileSync(join(f.files, rf)) : Buffer.from(JSON.stringify(rowsObjectOf(f, t)))
    const sha = createHash('sha256').update(bytes).digest('hex')
    rowsObjects.set(`/api/v2/o/r/${seg}/${t}/fx/${sha}`, bytes)
    const n = JSON.parse(bytes.toString('utf8')).rows.length
    // (a corpus paper: its rows as our server's run writes them, in the units' reading order, every unit but those the paper
    // keeps, cut into DELTAS objects: `modes[seg]` 'deltas' gives them one at a time, a translation under way. A run's rows
    // in the order the run made them (runRowsOf); over the dump's, a unit the dump has no row of read as its own text)
    if (!rf) {
      const dumpRows = new Map(JSON.parse(bytes.toString('utf8')).rows.map((r) => [r.id, r]))
      const plain = (ps) => ps.map((x) => (x.t === 'text' ? x.s : x.content ? plain(x.content) : '')).join('')
      const all = f.runRows ? [...dumpRows.values()] : []
      if (!f.runRows)
        for (const u of head.units)
          for (const x of JSON.parse(readFileSync(join(f.bundle, `${u}.units`), 'utf8')).units)
            if (!x.kept && !all.some((r) => r.id === x.id))
              all.push(
                dumpRows.get(x.id) ?? {
                  id: x.id,
                  ok: true,
                  content: [{ t: 'text', s: plain(x.content) || '·' }],
                  by: 'fx',
                },
              )
      const list = []
      for (let k = 0; k < DELTAS; k++) {
        const b = Buffer.from(
          JSON.stringify({
            format: 1,
            rows: all.slice(Math.floor((k * all.length) / DELTAS), Math.floor(((k + 1) * all.length) / DELTAS)),
          }),
        )
        const sha = createHash('sha256').update(b).digest('hex')
        rowsObjects.set(`/api/v2/o/r/${seg}/${t}/fx/${sha}`, b)
        list.push({ path: `r/${seg}/${t}/fx/${sha}`, sha256: sha, bytes: b.length })
      }
      deltasOf[seg] = { target: t, list, total: all.length }
    }
    targets[t] = {
      attempt: 1,
      state: 'done',
      why: null,
      retryAt: null,
      at: 0,
      translator: 'fx',
      units: null,
      rows: [{ path: `r/${seg}/${t}/fx/${sha}`, sha256: sha, bytes: bytes.length }],
      done: n,
      total: n,
      view: 1,
    }
  }
  docs[seg] = {
    v: 1,
    pv: seg,
    epoch: 'e1',
    rev: 1,
    paper: head.paper.id,
    version: head.paper.version,
    prepare: {
      attempt: 1,
      state: 'done',
      why: null,
      retryAt: null,
      at: 0,
      build: 'fx',
      stage: null,
      units: [sourceRef, ...head.units.map(refOf)],
      html: null,
    },
    layer: {
      catalog: refOf(headDigest),
      units: [sourceRef, ...head.units.map(refOf)],
      format: 1,
      build: 'fx',
      stale: false,
    },
    targets,
  }
}
/** a corpus paper's rows for target `t`: its run's, else its dump's */
function rowsObjectOf(f, t) {
  return f.runRows?.[t] ?? rowsOfDump(JSON.parse(readFileSync(join(f.files, f.dumps[t]), 'utf8')))
}
/** a corpus dump's rows: a row a unit, its text the dump's (what is painted is the dump) */
function rowsOfDump(dump) {
  return {
    format: 1,
    rows: dump.units.map((u) => ({
      id: u.id,
      ok: true,
      content: [{ t: 'text', s: u.lines.map((l) => l.text).join(' ') }],
      by: 'baseline',
    })),
  }
}
/**
 * A seed's layer of fixture `name` (--seed=i2-left, i2-neighbour): its add-on followed by a section of the seed's own that
 * writes page 1's content stream again (an incremental update, as the add-on is one over arXiv's file), the fault in it; a head
 * naming that add-on, served under the fixture's objects, and the fixture's index pointing at it. `i2-left` takes a show of
 * axt:1.1.t (the third line of the first paragraph) out of its group; `i2-neighbour` puts the first show of axt:3.1.t (the
 * paragraph after the heading) inside axt:2.1.t (the heading's text) too. Our own fixture's bytes, never a paper's
 */
function seedLayer(name, seed) {
  const f = fixtures[name]
  const head = JSON.parse(readFileSync(join(f.bundle, 'head.json'), 'utf8'))
  const addOn = readFileSync(join(f.bundle, `${head.addOn.digest}.addon`))
  const s = addOn.toString('latin1')
  const objs = /(\d+) 0 obj\s*<<([^>]*?)\/Length (\d+)([^>]*)>>\s*stream\r?\n/g
  let num = null,
    text = null
  for (let m = objs.exec(s); m; m = objs.exec(s)) {
    const at = m.index + m[0].length
    const t = inflateSync(addOn.subarray(at, at + Number(m[3]))).toString('latin1')
    if (t.includes('/OC /axt1.1.t BDC')) {
      num = m[1]
      text = t
      break
    }
  }
  if (!text) throw new Error(`seed ${seed}: no content stream of ${name}'s page 1 in its add-on`)
  const was = text
  if (seed === 'i2-left') text = text.replace(/\/OC \/axt1\.1\.t BDC (\(stay the pages[^)]*\) Tj) EMC/, '$1')
  else text = text.replace(/\/OC \/axt3\.1\.t BDC (\([^)]*\) Tj) EMC/, '/OC /axt2.1.t BDC /OC /axt3.1.t BDC $1 EMC EMC')
  if (text === was) throw new Error(`seed ${seed}: the show it moves is not in ${name}'s page 1`)
  const trailer = [...s.matchAll(/trailer\s*<<([\s\S]*?)>>\s*startxref\s+(\d+)/g)].at(-1)
  const key = (k) => new RegExp(`/${k} (\\d+(?: 0 R)?)`).exec(trailer[1])?.[1]
  const body = deflateSync(Buffer.from(text, 'latin1'))
  const base = readFileSync(f.pdf).length + addOn.length
  const obj = Buffer.concat([
    Buffer.from(`\n${num} 0 obj\n<< /Filter /FlateDecode /Length ${body.length} >>\nstream\n`, 'latin1'),
    body,
    Buffer.from('\nendstream\nendobj\n', 'latin1'),
  ])
  const tail =
    `xref\n${num} 1\n${String(base + 1).padStart(10, '0')} 00000 n\r\n` +
    `trailer\n<< /Size ${key('Size')} /Root ${key('Root')}${key('Info') ? ` /Info ${key('Info')}` : ''} /Prev ${trailer[2]} >>\n` +
    `startxref\n${base + obj.length}\n%%EOF\n`
  const seeded = Buffer.concat([addOn, obj, Buffer.from(tail, 'latin1')])
  const digest = createHash('sha256').update(seeded).digest('hex')
  const h = write('head', { ...head, addOn: { digest, bytes: seeded.length } })
  const seg = indexOf[name].seg
  twinObjects.set(`/api/v2/o/p/${seg}/fx/${digest}`, seeded)
  twinObjects.set(`/api/v2/o/p/${seg}/fx/${h.digest}`, Buffer.from(h.bytes))
  indexOf[name].head = h.digest
}
if (SEED === 'i2-left' || SEED === 'i2-neighbour') seedLayer('s1-columns', SEED)
const fixtureRoute = {
  prefix: '/fixtures/',
  handle(_req, res, url) {
    const [, , name, file] = url.pathname.split('/')
    const f = fixtures[name]
    if (!f) return false
    if (file === 'index.json') {
      res.writeHead(200, { 'content-type': 'application/json' })
      return res.end(JSON.stringify(indexOf[name]))
    }
    // (a corpus paper's rows: its run's, else those of its dump's units, a row each, whatever their text: the dump is what is
    // painted)
    if (/\.rows\.json$/.test(file) && f.rows[file.split('.')[0]] === null) {
      res.writeHead(200, { 'content-type': 'application/json' })
      return res.end(JSON.stringify(rowsObjectOf(f, file.split('.')[0])))
    }
    // (the full-width punctuation's check's rows, punct.mjs: written for it, given the fixture's own units' ids)
    const punct = /^([a-zA-Z-]+)\.rows\.json$/.exec(file ?? '')?.[1]
    if (punct && PUNCT_TARGETS.includes(punct) && existsSync(join(f.files, 'de.rows.json'))) {
      const rows = punctRows(punct, JSON.parse(readFileSync(join(f.files, 'de.rows.json'), 'utf8')).rows)
      if (rows) {
        res.writeHead(200, { 'content-type': 'application/json' })
        return res.end(JSON.stringify(rows))
      }
    }
    const at = join(f.files, file)
    if (!existsSync(at)) return false
    res.writeHead(200, { 'content-type': 'application/json' })
    return res.end(readFileSync(at))
  },
}
/** a paper's layer made again in a directory of its own (`moved`): the stale scenario's new build (`rebuilt`: its head, its own
 *  parts, the add-on and the units as they were), every object under `fx2`, the document naming it there */
const movedDoc = (d) => ({
  ...d,
  rev: 3,
  layer: {
    ...d.layer,
    catalog: { ...rebuilt[d.pv].catalog, path: rebuilt[d.pv].catalog.path.replace('/fx/', '/fx2/') },
    units: d.layer.units.map((u) => ({ ...u, path: u.path.replace('/fx/', '/fx2/') })),
  },
})
/** an object of the layer made again, by its digest: the bundle's file, or one of the new build's */
const movedObject = (seg, digest) => {
  const file = readdirSync(bundleOf[seg]).find((x) => x.startsWith(`${digest}.`))
  return file ? readFileSync(join(bundleOf[seg], file)) : (twinObjects.get(`/api/v2/o/p/${seg}/fx/${digest}`) ?? null)
}
/** the target's rows less those of the units only page `page` holds (`late-page`), an object of its own, by its ref */
const rowsLess = (seg, t, page) => {
  const pagesOf = new Map()
  for (const d of partsOfHead[seg]) {
    const part = JSON.parse(readFileSync(join(bundleOf[seg], `${d}.part`), 'utf8'))
    for (const m of part.flows.flat())
      if (typeof m.text === 'string') pagesOf.set(m.text, (pagesOf.get(m.text) ?? new Set()).add(part.page))
  }
  const was = docs[seg].targets[t].rows[0]
  const all = JSON.parse(rowsObjects.get(`/api/v2/o/${was.path}`).toString('utf8'))
  const alone = (id) => pagesOf.get(id)?.size === 1 && pagesOf.get(id).has(page)
  const bytes = Buffer.from(JSON.stringify({ ...all, rows: all.rows.filter((r) => !alone(r.id)) }))
  const sha256 = createHash('sha256').update(bytes).digest('hex')
  const path = was.path.replace(was.sha256, sha256)
  rowsObjects.set(`/api/v2/o/${path}`, bytes)
  return { path, sha256, bytes: bytes.length }
}
/** a paper whose layer our server no longer offers (`released`: a release moved its build while a tab showed it): no layer, no
 *  target's rows, its old prepare done until an open prepares it again, then that prepare running */
const unoffered = (d, running) => ({
  ...d,
  rev: running ? 4 : 3,
  layer: null,
  prepare: { ...d.prepare, attempt: 2, state: running ? 'running' : 'done', stage: running ? 'compiling' : null },
  targets: {},
})
/** a paper of a stale layer once opened (as our server treats it): prepared again, the old layer served meanwhile, the target's
 *  work made by the open and not started (none of the wanted units told yet) */
const staleOpened = (d, target) => ({
  ...d,
  rev: 3,
  prepare: { ...d.prepare, attempt: 2, state: 'running', stage: 'compiling' },
  layer: { ...d.layer, stale: true },
  targets: target ? { [target]: { ...d.targets[target], attempt: 0, state: 'none', rows: [], done: 0, total: 0 } } : {},
})
const v2Route = {
  prefix: '/api/v2/',
  handle(req, res, url) {
    const json = (status, body, headers = {}) => {
      res.writeHead(status, { 'content-type': 'application/json', ...headers })
      res.end(JSON.stringify(body))
    }
    // (an original our server cannot give now: the original lost)
    if (url.pathname.startsWith('/api/v2/o/broken/')) return json(503, { error: 'unavailable' })
    // (a layer made again in a directory of its own, `moved`, as the first part of the old one is asked: that part and every
    // object of the old directory after it gone, as our server answers an object deleted (404, its word `gone`); the new
    // directory's objects served)
    const mv = /^\/api\/v2\/o\/p\/([^/]+)\/(fx2?)\/([0-9a-f]{64})$/.exec(url.pathname)
    if (mv && modes[mv[1]]?.kind === 'moved') {
      const m = modes[mv[1]]
      if (mv[2] === 'fx') {
        if (!m.switched && partsOfHead[mv[1]].includes(mv[3])) {
          m.switched = true
          m.from = v2log.length
        }
        if (!m.switched) return false
        m.gone = (m.gone ?? 0) + 1
        return json(404, { error: 'gone' })
      }
      const bytes = movedObject(mv[1], mv[3])
      if (!bytes) return json(404, { error: 'gone' })
      answerBytes(req, res, bytes)
      return true
    }
    if (url.pathname.startsWith('/api/v2/papers/')) {
      const seg = url.pathname.slice('/api/v2/papers/'.length)
      v2log.push({ what: 'follow', seg, query: url.search, at: performance.now() })
      const d = withCites(docs[seg] ?? Object.values(docs).find((x) => x.pv.replace(/v\d+$/, '') === seg))
      if (!d) return json(404, { error: 'not-found' })
      const m = modes[d.pv]
      // (a paper not opened, whose open is refused for now: the visitor's new papers spent, an hour on, in the open's answer as our
      // server words it; a prepare that cannot be made, with our server's word on arXiv's HTML version)
      if (m?.kind === 'refused') return json(404, { error: 'not-opened' })
      if (m?.kind === 'cannot')
        return json(200, {
          ...d,
          rev: 2,
          layer: null,
          prepare: { ...d.prepare, state: 'failed', why: 'cannot-typeset', html: m.html },
          targets: {},
        })
      if (m?.kind === 'not-opened' && !m.opened) return json(404, { error: 'not-opened' })
      if (m?.kind === 'not-opened' && performance.now() - m.opened < (m.prepareMs ?? 800))
        return json(200, {
          ...d,
          rev: 1,
          layer: null,
          prepare: { ...d.prepare, state: 'running', stage: 'compiling' },
          targets: {},
        })
      // (the target still running for `runningMs` after the prepare, the first half of its rows in: the run under way, some of
      // it there and the rest to come, as the reader waits for a run, chrome/events.ts)
      if (m?.kind === 'not-opened' && m.runningMs && performance.now() - m.opened < (m.prepareMs ?? 800) + m.runningMs)
        return json(200, {
          ...d,
          rev: 2,
          targets: Object.fromEntries(
            Object.entries(d.targets).map(([t, x]) => {
              const all = JSON.parse(rowsObjects.get(`/api/v2/o/${x.rows[0].path}`).toString('utf8'))
              const bytes = Buffer.from(
                JSON.stringify({ ...all, rows: all.rows.slice(0, Math.ceil(all.rows.length / 2)) }),
              )
              const sha256 = createHash('sha256').update(bytes).digest('hex')
              const path = x.rows[0].path.replace(x.rows[0].sha256, sha256)
              rowsObjects.set(`/api/v2/o/${path}`, bytes)
              return [t, { ...x, state: 'running', rows: [{ path, sha256, bytes: bytes.length }] }]
            }),
          ),
        })
      // (then the run done, its rows whole: a document newer than the running one)
      if (m?.kind === 'not-opened' && m.runningMs) return json(200, { ...d, rev: 3 })
      // (the target's rows arriving: one delta more each `every` ms from the first follow, the run done with the last)
      if (m?.kind === 'deltas') {
        const ds = deltasOf[d.pv]
        m.start ??= performance.now()
        const k = Math.min(ds.list.length, 1 + Math.floor((performance.now() - m.start) / m.every))
        m.told = Math.max(m.told ?? 0, k)
        return json(200, {
          ...d,
          rev: 1 + k,
          targets: {
            [ds.target]: {
              ...d.targets[ds.target],
              state: k < ds.list.length ? 'running' : 'done',
              rows: ds.list.slice(0, k),
              done: Math.round((k * ds.total) / ds.list.length),
              total: ds.total,
            },
          },
        })
      }
      // (the rows of the units page `page` alone holds held back for `after` ms from the first follow, the run going on
      // meanwhile, then the run done, its rows whole: that page waits for them while the page after it is laid and drawn; the
      // weight check's race, page 2's overlay in place before page 1's)
      if (m?.kind === 'late-page') {
        m.start ??= performance.now()
        if (performance.now() - m.start >= m.after) return json(200, { ...d, rev: 3 })
        const [t, x] = Object.entries(d.targets)[0]
        return json(200, {
          ...d,
          rev: 2,
          targets: { [t]: { ...x, state: 'running', rows: [rowsLess(d.pv, t, m.page)] } },
        })
      }
      // (a layer of another build than the one our server runs and no run of the target (staging, 2026-11-08: PIPELINE 77 to 78,
      // 1706.03762v7): served as it is, nothing started, until an open; then the old layer while the paper is prepared again,
      // the target's run made and not started; then the new build's catalog, a head of parts of its own, and the target's rows)
      if (m?.kind === 'stale') {
        if (!m.opened)
          return json(200, {
            ...d,
            rev: 2,
            prepare: { ...d.prepare, attempt: 1 },
            layer: { ...d.layer, stale: true },
            targets: {},
          })
        if (performance.now() - m.opened < m.prepareMs) return json(200, staleOpened(d, url.searchParams.get('t')))
        return json(200, {
          ...d,
          rev: 4,
          prepare: { ...d.prepare, attempt: 2 },
          layer: { ...d.layer, catalog: rebuilt[d.pv].catalog },
        })
      }
      // (the target's run started again on the rows held (staging, 2026-11-11: 2610.21924v1's attempts 3 and 4 after a deploy):
      // done, the paper being prepared again so that the follow keeps a run's pace; then a new attempt running whose rows are the
      // same, restated in an object of their own; then that attempt done)
      if (m?.kind === 'again') {
        m.start ??= performance.now()
        const k = Math.floor((performance.now() - m.start) / m.after)
        const t = Object.keys(d.targets)[0]
        const was = d.targets[t].rows[0]
        const bytes = Buffer.concat([rowsObjects.get(`/api/v2/o/${was.path}`), Buffer.from('\n')])
        const sha256 = createHash('sha256').update(bytes).digest('hex')
        const path = was.path.replace(was.sha256, sha256)
        rowsObjects.set(`/api/v2/o/${path}`, bytes)
        const again = { path, sha256, bytes: bytes.length }
        m.again = sha256
        m.phase = Math.min(2, k)
        return json(200, {
          ...d,
          rev: 2 + m.phase,
          prepare: m.phase < 2 ? { ...d.prepare, attempt: 2, state: 'running', stage: 'compiling' } : d.prepare,
          targets: {
            [t]:
              m.phase === 0
                ? d.targets[t]
                : {
                    ...d.targets[t],
                    attempt: 2,
                    state: m.phase === 1 ? 'running' : 'done',
                    rows: [again],
                    done: m.phase === 1 ? 0 : d.targets[t].done,
                  },
          },
        })
      }
      // (a newer catalog once the check says so: the same layer under the twin head. Our server makes one by a prepare again,
      // the layer before it served meanwhile, and the follow keeps its pace of a run while that prepare runs; a document in
      // which nothing runs is followed again on the reader's wake alone, reader.ts: an object answered gone)
      if (m?.kind === 'recatalog')
        return m.switched
          ? json(200, { ...d, rev: 3, layer: { ...d.layer, catalog: twins[d.pv] } })
          : json(200, { ...d, rev: 2, prepare: { ...d.prepare, state: 'running', stage: 'compiling' } })
      // (the layer made again over another file once the check says so (REHEAD): a newer catalog whose head names that file, the
      // follow at a run's pace before it)
      if (m?.kind === 'rehead')
        return m.switched
          ? json(200, { ...d, rev: 3, layer: { ...d.layer, catalog: REHEAD.catalog } })
          : json(200, { ...d, rev: 2, prepare: { ...d.prepare, state: 'running', stage: 'compiling' } })
      // (a layer made again in a directory of its own once a part of the old one is asked: nothing runs before or after)
      if (m?.kind === 'moved') return json(200, m.switched ? movedDoc(d) : { ...d, rev: 2 })
      // (the proven source's paper prepared again over its file remade once our server's copy is asked: a layer of its own)
      if (m?.kind === 'remade') return json(200, m.switched ? LONG.remade : { ...d, rev: 2 })
      // (a release while a tab shows the layer, once the check says so: no layer offered, the paper prepared again once opened,
      // `prepareMs` long, then the new build's catalog, a head of parts of its own, and the target's rows)
      if (m?.kind === 'released') {
        if (!m.released) return json(200, { ...d, rev: 2 })
        if (!m.opened || performance.now() - m.opened < m.prepareMs) return json(200, unoffered(d, !!m.opened))
        return json(200, {
          ...d,
          rev: 5,
          prepare: { ...d.prepare, attempt: 2 },
          layer: { ...d.layer, catalog: rebuilt[d.pv].catalog },
        })
      }
      return json(200, { ...d, rev: 2 })
    }
    if (url.pathname === '/api/v2/open' && req.method === 'POST') {
      let body = ''
      req.on('data', (c) => (body += c))
      req.on('end', () => {
        const ask = JSON.parse(body || '{}')
        v2log.push({ what: 'open', ask, at: performance.now() })
        const d = Object.values(docs).find((x) => x.paper === ask.paper)
        if (!d) return json(404, { error: 'not-found' })
        const m = modes[d.pv]
        // (a refusal of the open's new work, as format's OpenAnswer has it: the paper's document, nothing started, and the
        // refusal's instant, its wait to the millisecond and in seconds)
        const refusedFor = (why, s) => ({
          doc: {
            ...d,
            rev: 0,
            layer: null,
            prepare: { ...d.prepare, state: 'none', stage: null, units: [] },
            targets: {},
          },
          follow: null,
          refused: { why, retryAt: Date.now() + s * 1000, retryAfterMs: s * 1000, retryAfterS: s },
        })
        if (m?.kind === 'refused') return json(200, refusedFor('quota', 3600))
        // (our server at capacity for the first `busy` opens: refused in the open's answer, asked again a second on)
        if (m?.busy > 0) {
          m.busy--
          return json(200, refusedFor('busy', 1))
        }
        if (m) m.opened ??= performance.now()
        if (m?.kind === 'stale') return json(200, { doc: staleOpened(d, ask.target), follow: null })
        if (m?.kind === 'released') return json(200, { doc: unoffered(d, true), follow: null })
        json(200, {
          doc: {
            ...d,
            rev: 1,
            layer: null,
            prepare: { ...d.prepare, state: 'running', stage: 'compiling' },
            targets: {},
          },
          follow: null,
        })
      })
      return true
    }
    const rows = rowsObjects.get(url.pathname)
    if (rows) {
      res.writeHead(200, {
        'content-type': 'application/json',
        etag: `"${url.pathname.split('/').pop().slice(0, 16)}"`,
      })
      res.end(rows)
      return true
    }
    const twin = twinObjects.get(url.pathname)
    if (twin) {
      answerBytes(req, res, twin)
      return true
    }
    return false
  },
}
/** our site's static files the reader's own typesetter reads (compose/served.ts): the faces' tables, their slices and the
 *  hyphenation patterns, where this machine has them (the website's build's, read in place: licensed faces are never copied
 *  here): AXT_FACE_TABLES the tables' directory, AXT_FACE_SLICES the slices' directories joined by ':', AXT_HYPH the
 *  patterns' directory, none by default; none, the checks that need them say so and pass nothing */
const SITE = {
  tables: process.env.AXT_FACE_TABLES ?? null,
  slices: (process.env.AXT_FACE_SLICES ?? '').split(':').filter(Boolean),
  hyph: process.env.AXT_HYPH ?? null,
}
const siteHas =
  SITE.tables !== null && existsSync(join(SITE.tables, 'index.json')) && SITE.slices.some((d) => existsSync(d))
/** why the checks that need the served faces pass nothing: the directory that lacks them, or the variables to set */
const siteNone =
  SITE.tables === null
    ? 'no served faces: AXT_FACE_TABLES and AXT_FACE_SLICES unset'
    : `no served faces at ${SITE.tables}`
const siteLog = []
const siteRoute = {
  prefix: '/',
  handle(_req, res, url) {
    const table = /^\/static-fonts\/([a-z0-9-]+)\.json$/.exec(url.pathname)?.[1]
    const slice = /^\/static-fonts\/([0-9a-f]{16}\.woff2)$/.exec(url.pathname)?.[1]
    const hyph = /^\/hyph\/([a-z-]+)\.json$/.exec(url.pathname)?.[1]
    if (!table && !slice && !hyph) return false
    siteLog.push(url.pathname + url.search)
    const file = table
      ? SITE.tables && join(SITE.tables, `${table}.json`)
      : slice
        ? SITE.slices.map((d) => join(d, slice)).find((f) => existsSync(f))
        : SITE.hyph && join(SITE.hyph, `${hyph}.json`)
    if (!file || !existsSync(file)) {
      res.writeHead(404)
      return res.end()
    }
    res.writeHead(200, { 'content-type': slice ? 'font/woff2' : 'application/json' })
    return res.end(readFileSync(file))
  },
}
/**
 * Our site's faces stood in by files of our own, read by compose/served.ts as it reads the site's: every face of the catalogue
 * in one group, `stand-in`, in three slices (the printable ASCII but 'b'; 'b' alone, which 8 of s1-columns' 15 German rows hold;
 * everything past ASCII), each slice's file PDF.js's own Liberation Sans (its bytes: the slice's code points are its
 * unicode-range), every language's patterns none. Served while a check sets `standIn`, whose `plan(k, n)` says how the n-th ask
 * (from 1) of a file of slice k answers: 'drop' (aborted in the browser, as a link that drops requests: a failure for now), 404
 * (not there), 'big' (a body past the reader's bound for a slice, CAPS.slice's 4 MiB), 'nofont' (bytes of our own no face is
 * made of), 'cut' (the file's declared length, half its bytes, then the connection closed: a body the link cuts short), else
 * the file; every ask of a slice logged with its time (the page's route table: newPage)
 */
const STAND_IN_SLICES = [
  [0x20, 0x61, 0x63, 0x7e],
  [0x62, 0x62],
  [0xa0, 0x10ffff],
]
const STAND_IN_IDS = Object.keys((await import('@readarxiv/text')).FACES)
const STAND_IN_BYTES = readFileSync(join(REPO, 'node_modules/pdfjs-dist/standard_fonts/LiberationSans-Regular.ttf'))
const STAND_IN_FILE = /^\/static-fonts\/([0-9a-f]{2})[0-9a-f]{14}\.woff2$/
/** @type {{ plan: (k: number, n: number) => 'drop' | 404 | 'big' | 'nofont' | 'cut' | 'file', log: { path: string, at: number }[] } | null} */
let standIn = null
const standInRoute = {
  prefix: '/',
  handle(req, res, url) {
    if (!standIn) return false
    const json = (v) => {
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify(v))
    }
    if (url.pathname === '/static-fonts/index.json')
      return json({
        schema: 1,
        fonts: 'stand-in',
        faces: Object.fromEntries(STAND_IN_IDS.map((id) => [id, { group: 'stand-in' }])),
      })
    if (url.pathname === '/static-fonts/stand-in.json')
      return json({
        schema: 1,
        group: 'stand-in',
        slices: STAND_IN_SLICES,
        faces: Object.fromEntries(
          STAND_IN_IDS.map((id, i) => [
            id,
            STAND_IN_SLICES.map((_, k) => ({
              path: `static-fonts/${k.toString(16).padStart(2, '0')}${i.toString(16).padStart(14, '0')}.woff2`,
            })),
          ]),
        ),
      })
    if (/^\/hyph\/[a-z-]+\.json$/.test(url.pathname)) return json({ patterns: [], exceptions: [] })
    if (!STAND_IN_FILE.test(url.pathname)) return false
    // (cut short: its whole length declared, half its bytes sent, the connection closed)
    if (req.headers['x-stand-in'] === 'cut') {
      res.writeHead(200, { 'content-type': 'font/woff2', 'content-length': STAND_IN_BYTES.length })
      res.write(STAND_IN_BYTES.subarray(0, STAND_IN_BYTES.length >> 1))
      setTimeout(() => res.destroy(), 20)
      return true
    }
    res.writeHead(200, { 'content-type': 'font/woff2' })
    return res.end(STAND_IN_BYTES)
  },
}
/** the chrome page's face `late` (chrome.tsx `late`: the pages drawn in it wait for it, as a page waits for its CJK slices):
 *  PDF.js's own Liberation Sans, answered once `hold` (a check's) settles; each ask counted */
const lateFace = { asked: 0, hold: null }
const lateFaceRoute = {
  prefix: '/fonts/',
  handle(_req, res, url) {
    if (url.pathname !== '/fonts/late.ttf') return false
    lateFace.asked++
    Promise.resolve(lateFace.hold).then(() => {
      res.writeHead(200, { 'content-type': 'font/ttf' })
      res.end(STAND_IN_BYTES)
    })
    return true
  },
}
/**
 * The proven source's paper (docs/PDF-READER.md §11.5): s1-columns' layer over an original of several chunks, so that its
 * stream, its tail and a failover between two origins can be seen (every fixture's original is one chunk). Its original is
 * s1-columns' A followed by bytes of our own, to six chunks and a short seventh (PDF.js finds A's startxref reading back from the
 * file's end); its add-on s1-columns' with every offset its cross-reference names moved by those bytes (an incremental update's
 * entries are offsets in the composed file, its objects after the original's last byte; its /Prev is A's own); its head
 * s1-columns' with the original's facts and the add-on's made anew, a catalog of its own; its units, parts and rows s1-columns'.
 * `changed`: that original with one byte of chunk 3 changed; `trailer`: with one byte of its last chunk changed (bytes of our
 * own: the file still reads), whose layer made again is `remade` (a head of its own over that file, the same add-on: the file's
 * length is the same). Our server's copy at `/api/v2/o/arxiv/<seg>.pdf` (`longRoute`) and the hidden origin (`hidden`) serve
 * the one `longModes` names
 */
const LONG = { paper: '2600.00090v1', seg: '2600_00090v1' }
{
  const f = fixtures['s1-columns']
  const s1 = indexOf['s1-columns']
  const a = readFileSync(f.pdf)
  const total = 6 * 65536 + 1234
  let pad = ''
  for (let n = 0; a.length + pad.length < total; n++) pad += `% bytes of our own after the original's end, line ${n}\n`
  const original = Buffer.concat([a, Buffer.from(pad.slice(0, total - a.length), 'latin1')])
  const head = JSON.parse(readFileSync(join(f.bundle, 'head.json'), 'utf8'))
  const was = readFileSync(join(f.bundle, `${head.addOn.digest}.addon`)).toString('latin1')
  const shift = original.length - a.length
  const xrefAt = was.lastIndexOf('\nxref\n')
  if (xrefAt < 0 || was.indexOf('\nxref\n') !== xrefAt)
    throw new Error("s1-columns' add-on is not one section of its own")
  const moved = was.slice(xrefAt).replace(/^(\d{10}) (\d{5}) n/gm, (_, at, gen) => {
    if (Number(at) < a.length) throw new Error(`s1-columns' add-on names an object of the original's at ${at}`)
    return `${String(Number(at) + shift).padStart(10, '0')} ${gen} n`
  })
  const addOn = Buffer.from(
    was.slice(0, xrefAt) + moved.replace(/startxref\n(\d+)/, (_, n) => `startxref\n${Number(n) + shift}`),
    'latin1',
  )
  const sha = (b) => createHash('sha256').update(b).digest('hex')
  const h = write('head', {
    ...head,
    paper: { ...head.paper, id: LONG.paper.replace(/v\d+$/, '') },
    original: { bytes: original.length, sha256: sha(original), chunk: 65536, chunks: chunkDigests(original) },
    addOn: { digest: sha(addOn), bytes: addOn.length },
  })
  const dir = `/api/v2/o/p/${LONG.seg}/fx/`
  for (const file of readdirSync(f.bundle))
    if (/^[0-9a-f]{64}\./.test(file)) objects.set(`${dir}${file.split('.')[0]}`, join(f.bundle, file))
  twinObjects.set(`${dir}${sha(addOn)}`, addOn)
  twinObjects.set(`${dir}${h.digest}`, Buffer.from(h.bytes))
  twinObjects.set(`${dir}${s1.source}`, twinObjects.get(`/api/v2/o/p/${s1.seg}/fx/${s1.source}`))
  const here = (r) => ({ ...r, path: r.path.replace(`p/${s1.seg}/`, `p/${LONG.seg}/`) })
  const d = docs[s1.seg]
  docs[LONG.seg] = {
    ...d,
    pv: LONG.seg,
    paper: LONG.paper.replace(/v\d+$/, ''),
    prepare: { ...d.prepare, units: d.prepare.units.map(here) },
    layer: {
      ...d.layer,
      catalog: { path: `p/${LONG.seg}/fx/${h.digest}`, sha256: h.digest, bytes: h.bytes.length },
      units: d.layer.units.map(here),
    },
  }
  const changed = Buffer.from(original)
  changed[3 * 65536 + 100] = (changed[3 * 65536 + 100] ?? 0) ^ 0x01
  const trailer = Buffer.from(original)
  trailer[6 * 65536 + 100] = (trailer[6 * 65536 + 100] ?? 0) ^ 0x01
  const h2 = write('head', {
    ...head,
    paper: { ...head.paper, id: LONG.paper.replace(/v\d+$/, '') },
    original: { bytes: trailer.length, sha256: sha(trailer), chunk: 65536, chunks: chunkDigests(trailer) },
    addOn: { digest: sha(addOn), bytes: addOn.length },
  })
  twinObjects.set(`${dir}${h2.digest}`, Buffer.from(h2.bytes))
  const remade = {
    ...docs[LONG.seg],
    rev: 3,
    layer: {
      ...docs[LONG.seg].layer,
      catalog: { path: `p/${LONG.seg}/fx/${h2.digest}`, sha256: h2.digest, bytes: h2.bytes.length },
    },
  }
  Object.assign(LONG, {
    original,
    changed,
    trailer,
    remade,
    head: h.digest,
    objects: dir,
    chunks: Math.ceil(original.length / 65536),
  })
}
/**
 * The proven source's paper whose page 2 is read after its document opens (docs/PDF-READER.md §11.5): s1-columns' A, then
 * bytes of our own to chunk 3, then A's object 10 (page 2's content) again, then bytes of our own to six chunks and a short
 * seventh, then a cross-reference of the file's own naming that object, its /Prev A's (an incremental update of the file).
 * PDF.js opens it from its first chunk and its last two (its startxref in the last 1024 bytes), and reads chunk 3 to draw
 * page 2 alone (LONG's padding after A's end has PDF.js read every chunk back to A's startxref before it opens). Its add-on
 * s1-columns' with every offset moved by the bytes before it and its /Prev the file's last cross-reference; its head
 * s1-columns' with the file's facts; its units, parts and rows s1-columns'. `changed`: one byte of our own bytes in chunk 3
 * changed (the file reads, page 2 the same). Our server's copy (`lateRoute`) holds its whole GET after chunk 2 while
 * `lateModes.hold` stands, its ranges answered at once
 */
const LATE = { paper: '2600.00091v1', seg: '2600_00091v1', at: 3 }
{
  const f = fixtures['s1-columns']
  const s1 = indexOf['s1-columns']
  const a = readFileSync(f.pdf)
  const text = a.toString('latin1')
  const at10 = text.indexOf('\n10 0 obj\n') + 1,
    at11 = text.indexOf('\n11 0 obj\n') + 1
  const prevAt = Number(/startxref\n(\d+)\n%%EOF\s*$/.exec(text)?.[1])
  if (at10 < 1 || at11 <= at10 || !Number.isSafeInteger(prevAt))
    throw new Error("s1-columns' A: no object 10 before object 11, or no startxref")
  const ours = (n, from) => {
    let s = ''
    for (let k = 0; s.length < n; k++) s += `% bytes of our own ${from}, line ${k}\n`
    return Buffer.from(s.slice(0, n - 1) + '\n', 'latin1')
  }
  const obj10 = a.subarray(at10, at11)
  const off10 = LATE.at * 65536 + 512
  const before = Buffer.concat([a, ours(off10 - a.length, 'before page 2')])
  const total = 6 * 65536 + 1234
  const tailOf = (xref) =>
    Buffer.from(
      `xref\n10 1\n${String(off10).padStart(10, '0')} 00000 n \ntrailer\n<< /Size 14 /Root 2 0 R /Info 3 0 R /Prev ${prevAt} >>\nstartxref\n${xref}\n%%EOF\n`,
      'latin1',
    )
  // (the cross-reference's offset and the file's length both of six digits: the tail's length the same with either)
  const xrefAt = total - tailOf(total).length
  const original = Buffer.concat([
    before,
    obj10,
    ours(xrefAt - before.length - obj10.length, 'after page 2'),
    tailOf(xrefAt),
  ])
  if (
    String(xrefAt).length !== String(total).length ||
    original.length !== total ||
    original.indexOf('xref\n10 1\n', xrefAt - 1, 'latin1') !== xrefAt
  )
    throw new Error(`LATE's original is ${original.length} bytes, its cross-reference not at ${xrefAt}`)
  const head = JSON.parse(readFileSync(join(f.bundle, 'head.json'), 'utf8'))
  const was = readFileSync(join(f.bundle, `${head.addOn.digest}.addon`)).toString('latin1')
  const shift = original.length - a.length
  const xrefOf = was.lastIndexOf('\nxref\n')
  const moved = was.slice(xrefOf).replace(/^(\d{10}) (\d{5}) n/gm, (_, at, gen) => {
    if (Number(at) < a.length) throw new Error(`s1-columns' add-on names an object of the original's at ${at}`)
    return `${String(Number(at) + shift).padStart(10, '0')} ${gen} n`
  })
  const addOn = Buffer.from(
    was.slice(0, xrefOf) +
      moved
        .replace(/startxref\n(\d+)/, (_, n) => `startxref\n${Number(n) + shift}`)
        .replace(`/Prev ${prevAt} `, `/Prev ${xrefAt} `),
    'latin1',
  )
  if (!addOn.includes(`/Prev ${xrefAt} `)) throw new Error("s1-columns' add-on: its /Prev not moved")
  const sha = (b) => createHash('sha256').update(b).digest('hex')
  const h = write('head', {
    ...head,
    paper: { ...head.paper, id: LATE.paper.replace(/v\d+$/, '') },
    original: { bytes: original.length, sha256: sha(original), chunk: 65536, chunks: chunkDigests(original) },
    addOn: { digest: sha(addOn), bytes: addOn.length },
  })
  const dir = `/api/v2/o/p/${LATE.seg}/fx/`
  for (const file of readdirSync(f.bundle))
    if (/^[0-9a-f]{64}\./.test(file)) objects.set(`${dir}${file.split('.')[0]}`, join(f.bundle, file))
  twinObjects.set(`${dir}${sha(addOn)}`, addOn)
  twinObjects.set(`${dir}${h.digest}`, Buffer.from(h.bytes))
  twinObjects.set(`${dir}${s1.source}`, twinObjects.get(`/api/v2/o/p/${s1.seg}/fx/${s1.source}`))
  const here = (r) => ({ ...r, path: r.path.replace(`p/${s1.seg}/`, `p/${LATE.seg}/`) })
  const d = docs[s1.seg]
  docs[LATE.seg] = {
    ...d,
    pv: LATE.seg,
    paper: LATE.paper.replace(/v\d+$/, ''),
    prepare: { ...d.prepare, units: d.prepare.units.map(here) },
    layer: {
      ...d.layer,
      catalog: { path: `p/${LATE.seg}/fx/${h.digest}`, sha256: h.digest, bytes: h.bytes.length },
      units: d.layer.units.map(here),
    },
  }
  const changed = Buffer.from(original)
  changed[LATE.at * 65536 + 100] = (changed[LATE.at * 65536 + 100] ?? 0) ^ 0x01
  Object.assign(LATE, { original, changed, head: h.digest, chunks: Math.ceil(original.length / 65536) })
}
/**
 * s1-columns' layer made again over another file (docs/PDF-READER.md §11.5, the original made again once the reader has read):
 * s1-columns' A with its version's digit changed (the file reads, its pages the same), its head s1-columns' with that file's
 * facts (`catalog`, the document's under `modes[seg]` 'rehead' once switched), and our copy of that file at the address of its
 * digest (`reheadRoute`), as a host that forms it (Host.copy) asks it once the new head is read
 */
const REHEAD = {}
{
  const f = fixtures['s1-columns']
  const s1 = indexOf['s1-columns']
  const file = Buffer.from(readFileSync(f.pdf))
  const at = file.indexOf('%PDF-') + 7
  file[at] = file[at] === 0x35 ? 0x36 : 0x35
  const sha256 = createHash('sha256').update(file).digest('hex')
  const head = JSON.parse(readFileSync(join(f.bundle, 'head.json'), 'utf8'))
  const h = write('head', {
    ...head,
    original: { bytes: file.length, sha256, chunk: 65536, chunks: chunkDigests(file) },
  })
  twinObjects.set(`/api/v2/o/p/${s1.seg}/fx/${h.digest}`, Buffer.from(h.bytes))
  Object.assign(REHEAD, {
    file,
    copy: `/api/v2/o/arxiv/${s1.seg}/${sha256}.pdf`,
    catalog: { path: `p/${s1.seg}/fx/${h.digest}`, sha256: h.digest, bytes: h.bytes.length },
  })
}
const reheadRoute = {
  prefix: `/api/v2/o/arxiv/${indexOf['s1-columns'].seg}/`,
  handle(req, res, url) {
    if (url.pathname !== REHEAD.copy) return false
    answerBytes(req, res, REHEAD.file, { type: 'application/pdf' })
    return true
  },
}
/** what each of LATE's origins serves (`right` or `changed`), and our server's copy's whole GET held after chunk 2 while
 *  `hold` is a promise (the check's to resolve) */
const lateModes = { hidden: 'right', ours: 'right', hold: null }
const lateBytes = (mode) => (mode === 'changed' ? LATE.changed : LATE.original)
const lateRoute = {
  prefix: `/api/v2/o/arxiv/${LATE.seg}.pdf`,
  handle(req, res) {
    const bytes = lateBytes(lateModes.ours)
    const hold = lateModes.hold
    if (!hold || req.headers.range) {
      answerBytes(req, res, bytes, { type: 'application/pdf' })
      return true
    }
    res.writeHead(200, {
      'content-type': 'application/pdf',
      'content-length': bytes.length,
      'cache-control': 'no-store',
    })
    res.write(bytes.subarray(0, LATE.at * 65536))
    void hold.then(() => {
      if (!res.destroyed) res.end(bytes.subarray(LATE.at * 65536))
    })
    return true
  },
}
/** what each of the proven source's paper's origins serves: its original (`right`), the one changed in chunk 3 or in its last,
 *  or (the hidden origin's whole GET alone) its first three chunks, then the connection cut */
const longModes = { hidden: 'right', ours: 'right' }
const longBytes = (mode) => (mode === 'changed' ? LONG.changed : mode === 'trailer' ? LONG.trailer : LONG.original)
const longRoute = {
  prefix: `/api/v2/o/arxiv/${LONG.seg}.pdf`,
  handle(req, res) {
    // (the paper's layer made again over the file remade once our server's copy is asked: `remade`)
    if (modes[LONG.seg]?.kind === 'remade') modes[LONG.seg].switched = true
    answerBytes(req, res, longBytes(longModes.ours), { type: 'application/pdf' })
    return true
  },
}
/** our server's copies of the proven source's paper at the address of their digest (`/api/v2/o/arxiv/<seg>/<sha256>.pdf`):
 *  each address the bytes it names, whichever of them `longModes.ours` serves at the address that names the paper alone (our
 *  server keeps a copy of a file arXiv remade at the address of its digest, the first copy where it was); another digest 404 */
const longCopyRoute = {
  prefix: `/api/v2/o/arxiv/${LONG.seg}/`,
  handle(req, res, url) {
    const sha = (b) => createHash('sha256').update(b).digest('hex')
    const bytes = [LONG.original, LONG.changed, LONG.trailer].find(
      (b) => url.pathname === `/api/v2/o/arxiv/${LONG.seg}/${sha(b)}.pdf`,
    )
    if (!bytes) {
      res.writeHead(404, { 'content-type': 'application/json' })
      res.end('{"error":"gone"}')
      return true
    }
    answerBytes(req, res, bytes, { type: 'application/pdf' })
    return true
  },
}
/**
 * A document of our own whose pages are not of one box: a landscape sheet between portrait ones (the shape of 2612.40554v1's
 * page 13), and every other way a page's box differs from page 1's. Each page a rule round its box, its number at its top.
 * `turns`: each page's /Rotate; what each page's box is, as a reader sees it, is PDF.js's to say
 */
const BOXES = {
  path: '/api/v2/o/arxiv/2600_00092v1.pdf',
  turns: [],
  // (page 1's links to a page as a whole: on a page turned on its side, or on its head, no point of the file is its top)
  whole: [
    [5, '/Fit'],
    [6, '/FitB'],
    [6, '/XYZ null null null'],
  ],
}
{
  const letter = [0, 0, 612, 792]
  const sheets = [
    { box: letter },
    { box: letter, rotate: 90 },
    { box: [0, 0, 612, 1292] },
    { box: [0, 0, 1224, 792] },
    { box: letter, rotate: 270 },
    { box: letter, rotate: 180 },
    { box: letter, crop: [90, 60, 540, 700] },
    { box: letter },
    { box: letter, rotate: 90 },
    { box: letter, unit: 1.5 },
    { box: [0, 0, 595.276, 841.89] },
    { box: letter },
  ]
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    `<< /Type /Pages /Count ${sheets.length} /Kids [${sheets.map((_, i) => `${4 + 2 * i} 0 R`).join(' ')}] >>`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ]
  const links = BOXES.whole.map(
    ([n, dest], i) =>
      `<< /Type /Annot /Subtype /Link /Rect [100 ${600 - 60 * i} 260 ${630 - 60 * i}] /Dest [${2 + 2 * n} 0 R ${dest}] >>`,
  )
  for (const [i, { box, crop, rotate, unit }] of sheets.entries()) {
    const [x0, y0, x1, y1] = crop ?? box
    objects.push(
      `<< /Type /Page /Parent 2 0 R /MediaBox [${box.join(' ')}] ${crop ? `/CropBox [${crop.join(' ')}] ` : ''}${
        rotate ? `/Rotate ${rotate} ` : ''
      }${unit ? `/UserUnit ${unit} ` : ''}${i ? '' : `/Annots [${links.join(' ')}] `}/Resources << /Font << /F1 3 0 R >> >> /Contents ${5 + 2 * i} 0 R >>`,
      {
        dict: '',
        data: `4 w ${x0 + 12} ${y0 + 12} ${x1 - x0 - 24} ${y1 - y0 - 24} re S BT /F1 36 Tf ${x0 + 40} ${y1 - 70} Td (page ${i + 1}) Tj ET`,
      },
    )
  }
  Object.assign(BOXES, { bytes: Buffer.from(pdf(objects)), turns: sheets.map((s) => s.rotate ?? 0) })
}
const boxesRoute = {
  prefix: BOXES.path,
  handle(req, res) {
    answerBytes(req, res, BOXES.bytes, { type: 'application/pdf' })
    return true
  },
}
/** PDF.js's worker script as a check asks it served (`workerFault`): answered 503, its connection cut, or served whole with a
 *  throw of its own a moment after it has started (each build's; none: as built). Asked with `fault=503`, answered 503
 *  whatever the check (a worker the page made to fail: failOriginals) */
let workerFault = null
const workerRoute = {
  prefix: '/pdfjs/',
  handle(req, res, url) {
    if (!url.pathname.endsWith('/pdf.worker.min.mjs')) return false
    if (url.searchParams.get('fault') === '503') {
      res.writeHead(503).end()
      return true
    }
    if (!workerFault) return false
    if (workerFault === '503') res.writeHead(503).end()
    else if (workerFault === 'reset') res.destroy()
    else {
      const code = readFileSync(join(HERE, '.out', url.pathname), 'utf8')
      answerBytes(req, res, Buffer.from(`${code}\n;setTimeout(() => { throw Error('live') }, 180)`), {
        type: 'application/javascript',
      })
    }
    return true
  },
}
const server = await startServer({
  out: join(HERE, '.out'),
  objects,
  routes: [
    workerRoute,
    reheadRoute,
    longRoute,
    longCopyRoute,
    lateRoute,
    lateFaceRoute,
    boxesRoute,
    fixtureRoute,
    v2Route,
    standInRoute,
    siteRoute,
  ],
})
/**
 * The storage check's second origin (design-reduction 3g(2)): another server of ours on the loopback, at its own port, serving
 * originals of our own as a mirror of arXiv's would (open to CORS, a range a 206): s1-columns' A and sample-1's, each as it is
 * and with one byte changed (s1-columns' one chunk at its middle byte, its head read once the document is open: the chunk read
 * before it compared then; sample-1's third chunk, its head read before any byte: each chunk compared as it is given), never
 * anything else. `chunks` each one's digests as the head writes them: s1-columns' layer's head's own,
 * sample-1's made by the head's recipe (format's chunkDigests: it has no layer)
 */
const elsewhereFiles = new Map()
{
  const s1 = readFileSync(fixtures['s1-columns'].pdf)
  const s1Head = JSON.parse(readFileSync(join(fixtures['s1-columns'].bundle, 'head.json'), 'utf8'))
  const sampleBytes = readFileSync(sample)
  const changed = (b, at) => {
    const c = Buffer.from(b)
    c[at] = (c[at] ?? 0) ^ 0x01
    return c
  }
  const sampleAt = 2 * 65536 + 4096
  elsewhereFiles.set('s1.pdf', { bytes: s1, chunks: s1Head.original.chunks })
  elsewhereFiles.set('s1-changed.pdf', {
    bytes: changed(s1, s1.length >> 1),
    chunks: s1Head.original.chunks,
    at: s1.length >> 1,
  })
  elsewhereFiles.set('sample.pdf', { bytes: sampleBytes, chunks: chunkDigests(sampleBytes) })
  elsewhereFiles.set('sample-changed.pdf', {
    bytes: changed(sampleBytes, sampleAt),
    chunks: chunkDigests(sampleBytes),
    at: sampleAt,
  })
  if (chunkDigests(s1) !== s1Head.original.chunks) throw new Error("s1-columns' A is not the one its head names")
}
const elsewhere = await startServer({
  out: join(HERE, '.out'),
  routes: [
    {
      prefix: '/o/',
      handle(req, res, url) {
        const f = elsewhereFiles.get(url.pathname.slice(3))
        if (req.method === 'OPTIONS') {
          res.writeHead(204, {
            'access-control-allow-origin': '*',
            'access-control-allow-headers': 'range',
            'access-control-allow-methods': 'GET, HEAD',
          })
          return res.end()
        }
        if (!f) return false
        answerBytes(req, res, f.bytes, { type: 'application/pdf', cors: true })
        return true
      },
    },
  ],
})
/**
 * The proven source's first origin: another server of ours on the loopback, at its own port, that answers as arXiv answers a
 * page (measured 2026-11-29: `access-control-allow-origin: *` and no exposed header, so that a page's script reads the status,
 * Content-Length and Content-Type alone; its Content-Range and ETag sent and hidden), serving the proven source's paper alone,
 * as `longModes.hidden` says
 */
const hidden = await startServer({
  out: join(HERE, '.out'),
  routes: [
    {
      prefix: '/h/',
      handle(req, res, url) {
        if (req.method === 'OPTIONS') {
          res.writeHead(204, {
            'access-control-allow-origin': '*',
            'access-control-allow-headers': 'range',
            'access-control-allow-methods': 'GET',
          })
          return res.end()
        }
        if (url.pathname === `/h/${LATE.paper}`) {
          answerBytes(req, res, lateBytes(lateModes.hidden), { type: 'application/pdf', cors: 'hidden' })
          return true
        }
        if (url.pathname !== `/h/${LONG.paper}`) return false
        const bytes = longBytes(longModes.hidden)
        // (the whole file asked and the connection cut after its first three chunks: a stream that fails mid-read)
        if (longModes.hidden === 'cut' && !req.headers.range) {
          res.writeHead(200, {
            'content-type': 'application/pdf',
            'content-length': bytes.length,
            'cache-control': 'no-store',
            'access-control-allow-origin': '*',
          })
          res.write(bytes.subarray(0, 3 * 65536))
          setTimeout(() => res.destroy(), 200)
          return true
        }
        answerBytes(req, res, bytes, { type: 'application/pdf', cors: 'hidden' })
        return true
      },
    },
  ],
})

const pw = await import('playwright')
// (AXT_HEADED=1: the browser shown, to watch a check run or hold a page open: AXT_HOLD)
const browser = await pw[browserName].launch({
  headless: !process.env.AXT_HEADED,
  args: browserName === 'chromium' ? [RESOLVER_WALL] : [],
})
const violations = []
const LINK = (() => {
  const m = /^(\d+),(\d+)$/.exec(process.env.AXT_LINK ?? '')
  return m ? { latency: Number(m[1]), bytesPerS: Number(m[2]) * 1024 } : null
})()
async function newPage(o = {}) {
  const context = await browser.newContext({
    viewport: o.viewport ?? { width: 1400, height: 900 },
    ...(o.screen ? { screen: o.screen } : {}),
    // (a touch device with no hover: the primary pointer coarse, `(hover: none)` true, Chromium's mobile emulation; Firefox has
    // no mobile emulation, and a touch screen alone makes its primary pointer coarse)
    ...(o.touch ? { hasTouch: true, ...(browserName === 'firefox' ? {} : { isMobile: true }) } : {}),
    deviceScaleFactor: o.dpr ?? 1,
  })
  const errors = []
  // (every page's errors hold also those its window is told of that no script threw, a ResizeObserver loop's among them: every
  // engine reports that one there, and only WebKit's driver gives it as a page error (told twice there), so that a check reading
  // them fails alike in each engine, wherever the reader is opened, resized or turned)
  await context.exposeBinding('__axtReported', (_, message) => {
    errors.push(String(message))
  })
  await context.addInitScript(() =>
    addEventListener('error', (e) => {
      if (e.error == null) globalThis.__axtReported?.(e.message)
    }),
  )
  await context.route('**/*', async (route) => {
    const req = route.request(),
      url = new URL(req.url())
    // (a stand-in face's file, answered as the check's plan says: aborted here, as in a browser on a link that drops it)
    const slice = standIn && url.origin === server.origin ? STAND_IN_FILE.exec(url.pathname) : null
    if (slice) {
      const n = standIn.log.filter((x) => x.path === url.pathname).length + 1
      standIn.log.push({ path: url.pathname, at: performance.now() })
      const how = standIn.plan(Number.parseInt(slice[1], 16), n)
      if (how === 'drop') return route.abort('connectionaborted')
      if (how === 404) return route.fulfill({ status: 404, body: '' })
      if (how === 'big')
        return route.fulfill({ status: 200, contentType: 'font/woff2', body: Buffer.alloc(5 * 1024 * 1024) })
      if (how === 'nofont')
        return route.fulfill({
          status: 200,
          contentType: 'font/woff2',
          body: Buffer.from('not a font: bytes of our own'),
        })
      if (how === 'cut') return route.continue({ headers: { ...req.headers(), 'x-stand-in': 'cut' } })
    }
    if (url.origin === server.origin || url.origin === elsewhere.origin || url.origin === hidden.origin)
      return route.continue()
    // the stand-in of arXiv's own server: its PDF by ranges, no entity-tag promised
    if (url.origin === 'https://arxiv.org' && url.pathname.startsWith('/pdf/')) {
      const file =
        papers[url.pathname.slice(5)] ??
        Object.entries(indexOf)
          .map(([n, x]) => (x.paper === url.pathname.slice(5) ? fixtures[n].pdf : null))
          .find(Boolean)
      if (file) {
        const bytes = readFileSync(file),
          m = /^bytes=(\d+)-(\d+)$/.exec(req.headers().range ?? '')
        const headers = {
          'access-control-allow-origin': '*',
          'access-control-expose-headers': 'content-range, etag, content-length',
          'content-type': 'application/pdf',
        }
        if (!m) return route.fulfill({ status: 200, headers, body: bytes })
        const a = Number(m[1]),
          b = Math.min(Number(m[2]), bytes.length - 1)
        return route.fulfill({
          status: 206,
          headers: { ...headers, 'content-range': `bytes ${a}-${b}/${bytes.length}` },
          body: bytes.subarray(a, b + 1),
        })
      }
    }
    // the stand-in of arXiv's abstract page (its citation_title) and its HTML version (none: 404)
    if (url.origin === 'https://arxiv.org' && /^\/(abs|html)\//.test(url.pathname)) {
      const id = url.pathname.split('/')[2] ?? ''
      const known = [...Object.values(indexOf).map((x) => x.paper), LONG.paper].some(
        (p) => p.replace(/v\d+$/, '') === id.replace(/v\d+$/, ''),
      )
      const headers = { 'access-control-allow-origin': '*', 'content-type': 'text/html' }
      if (url.pathname.startsWith('/html/') || !known) return route.fulfill({ status: 404, headers, body: '' })
      return route.fulfill({
        status: 200,
        headers,
        body: `<!doctype html><meta name="citation_title" content="A paper of our own (${id})"><title>${id}</title>`,
      })
    }
    violations.push(`${req.method()} ${url.href}`)
    return route.abort('blockedbyclient')
  })
  const page = await context.newPage()
  page.on('pageerror', (e) => errors.push(String(e)))
  page.on('console', (m) => {
    // (arXiv's answer that a paper has no HTML version is a 404 the reader asks for: expected)
    if (
      m.type() === 'error' &&
      !(/status of 404/.test(m.text()) && /^https:\/\/arxiv\.org\/html\//.test(m.location()?.url ?? ''))
    )
      errors.push(m.text())
  })
  // (AXT_LINK=<latency ms>,<KB/s>: the link shaped by the browser, for the measurements of the first laid page)
  if (LINK && browserName === 'chromium') {
    const cdp = await context.newCDPSession(page)
    await cdp.send('Network.emulateNetworkConditions', {
      offline: false,
      latency: LINK.latency,
      downloadThroughput: LINK.bytesPerS,
      uploadThroughput: LINK.bytesPerS,
    })
  }
  await page.goto(`${server.origin}/${o.path ?? ''}`)
  return { page, context, errors }
}

/** the resident memory (MiB) of the browser's renderer processes and of its GPU process, read by ps from the pids the browser's
 *  CDP names (the page's renderer runs its dedicated workers, PDF.js's among them; a GPU-backed canvas lives in the GPU process) */
async function processMiB() {
  if (browserName !== 'chromium') return null
  const cdp = await browser.newBrowserCDPSession()
  const { processInfo } = await cdp.send('SystemInfo.getProcessInfo')
  await cdp.detach()
  const { execFileSync } = await import('node:child_process')
  const rss = (type) => {
    const pids = processInfo.filter((p) => p.type === type).map((p) => p.id)
    if (!pids.length) return 0
    const out = execFileSync('ps', ['-o', 'rss=', '-p', pids.join(',')], { encoding: 'utf8' })
    return +(
      out
        .split('\n')
        .filter(Boolean)
        .reduce((a, x) => a + Number(x.trim()), 0) / 1024
    ).toFixed(1)
  }
  return { renderer: rss('renderer'), gpu: rss('GPU') }
}
const results = []
async function check(name, fn) {
  for (const [p, n] of named) if (name.includes(p)) named.set(p, n + 1)
  if (only && !only.some((o) => name.includes(o))) return
  if (skip?.some((o) => name.includes(o))) return
  const t = performance.now()
  try {
    const detail = await fn()
    results.push({ name, ok: true, ms: Math.round(performance.now() - t), detail })
    console.log(`ok   ${name}${detail ? ` ${JSON.stringify(detail)}` : ''}`)
  } catch (e) {
    results.push({ name, ok: false, error: String(e?.message ?? e) })
    console.log(`FAIL ${name}: ${e?.message ?? e}`)
  }
}
const assert = (c, m) => {
  if (!c) throw new Error(m)
}
const waitFor = async (page, fn, arg, ms = 15_000) => page.waitForFunction(fn, arg, { timeout: ms, polling: 50 })
const sameBoxes = (boxes) =>
  boxes.every(
    (b) =>
      b.left &&
      b.right &&
      Math.abs(b.left[0] - b.right[0]) < 0.02 &&
      Math.abs(b.left[1] - b.right[1]) < 0.02 &&
      b.left[2] === b.right[2],
  )

// ---------------------------------------------------------------- deliverable 3: the page stack under the right pane
/** every page of the original read and set up on the left's page views (each page's own box known) */
const boxesRead = (page) =>
  waitFor(page, () => {
    const { panes } = window.__h
    const n = panes?.probe().pages ?? 0
    return n > 0 && Array.from({ length: n }, (_, i) => panes.leftViewer.getPageView(i)).every((v) => v?.pdfPage)
  })
for (const [id, label] of [['2600.00001v1', 'sample-1'], ...(process.env.AXT_PAPER ? [['lab', 'lab']] : [])]) {
  const url = `/api/v2/o/arxiv/${id.replace('.', '_')}.pdf`
  await check(`stack: the original at once (${label})`, async () => {
    const { page, context, errors } = await newPage()
    const r = await page.evaluate((u) => window.__h.open(u), url)
    await waitFor(
      page,
      () =>
        window.__h.marks.some((m) => m.what === 'drawn' && m.side === 'right' && m.page === 1) &&
        window.__h.marks.some((m) => m.what === 'drawn' && m.side === 'left' && m.page === 1),
    )
    const marks = await page.evaluate(() => window.__h.marks)
    const first = (side) => marks.find((m) => m.what === 'drawn' && m.side === side && m.page === 1)?.at
    await context.close()
    assert(!errors.length, errors.join('; '))
    return { pages: r.pages, leftPage1Ms: Math.round(first('left')), rightPage1Ms: Math.round(first('right')) }
  })
  await check(`stack: every slot is the left's page box, at every scale (${label})`, async () => {
    const { page, context, errors } = await newPage()
    await page.evaluate((u) => window.__h.open(u), url)
    await boxesRead(page)
    const at1 = await page.evaluate(() => window.__h.boxes())
    assert(sameBoxes(at1), `at the first scale: ${JSON.stringify(at1.find((b) => !sameBoxes([b])))}`)
    const scales = []
    for (const step of [
      (z) => z.zoomBy(1.25),
      (z) => z.zoomBy(1.25),
      (z) => z.zoomTo('page-fit'),
      (z) => z.zoomTo(2.37),
      (z) => z.zoomTo('page-width'),
    ]) {
      await page.evaluate(`(${step.toString()})(window.__h.panes)`)
      await page.waitForTimeout(700)
      const b = await page.evaluate(() => window.__h.boxes())
      const s = await page.evaluate(() => window.__h.panes.scale)
      scales.push(s)
      assert(sameBoxes(b), `at scale ${s}: ${JSON.stringify(b.find((x) => !sameBoxes([x])))}`)
    }
    await context.close()
    assert(!errors.length, errors.join('; '))
    return { scales }
  })
  await check(`stack: a pinch over the right, about its point, committed once (${label})`, async () => {
    const { page, context, errors } = await newPage()
    await page.evaluate((u) => window.__h.open(u), url)
    await waitFor(page, () => window.__h.marks.some((m) => m.what === 'drawn' && m.side === 'right' && m.page === 1))
    const before = await page.evaluate(() => window.__h.panes.scale)
    const steps = await page.evaluate(async () => {
      const p = window.__h.panes,
        r = document.querySelector('.axt-pane.right').getBoundingClientRect()
      const at = [r.left + r.width / 2, r.top + r.height / 3]
      let previews = 0
      for (let i = 0; i < 8; i++) {
        p.pinch('right', 1.05, at)
        if (p.probe().pinching) previews++
        await new Promise((f) => requestAnimationFrame(f))
      }
      return { previews, scaleDuring: p.scale }
    })
    await page.waitForTimeout(500)
    const after = await page.evaluate(() => ({
      scale: window.__h.panes.scale,
      pinching: window.__h.panes.probe().pinching,
      boxes: window.__h.boxes(),
    }))
    await context.close()
    assert(!errors.length, errors.join('; '))
    assert(steps.scaleDuring === before, 'a step wrote the scale')
    assert(
      after.pinching === null && Math.abs(after.scale - Math.round(before * 1.05 ** 8 * 100) / 100) < 0.011,
      `committed at ${after.scale} from ${before}`,
    )
    assert(sameBoxes(after.boxes), `boxes differ after the pinch: ${JSON.stringify(after.boxes)}`)
    return { from: before, to: after.scale, previews: steps.previews }
  })
  await check(`stack: far pages let go within the budget, the focus kept (${label})`, async () => {
    const { page, context, errors } = await newPage()
    const r = await page.evaluate((u) => window.__h.open(u), url)
    if (r.pages < 8) {
      await context.close()
      return { skipped: `${r.pages} pages` }
    }
    await waitFor(page, () => window.__h.marks.some((m) => m.what === 'drawn' && m.side === 'right' && m.page === 1))
    await page.evaluate(() => window.__h.panes.right.focus(1))
    const walk = []
    for (const n of [Math.ceil(r.pages / 2), r.pages, 1, r.pages]) {
      await page.evaluate((n) => window.__h.panes.goToPage('right', n), n)
      await waitFor(
        page,
        (n) => window.__h.marks.some((m) => m.what === 'drawn' && m.side === 'right' && m.page === n),
        n,
      )
      await page.waitForTimeout(200)
      walk.push(
        await page.evaluate(() => {
          const p = window.__h.panes.probe()
          return { views: p['right.views'], near: p['right.near'], pixels: p['right.pixels'] }
        }),
      )
    }
    const focus = await page.evaluate(() => ({
      body: document.activeElement === document.body,
      page: document.activeElement?.dataset?.pageNumber ?? null,
    }))
    const budget = await page.evaluate(() => {
      const gb = navigator.deviceMemory
      return gb ? Math.min(128, Math.max(32, gb * 16)) * 2 ** 20 : 32 * 2 ** 20
    })
    await context.close()
    assert(!errors.length, errors.join('; '))
    assert(!focus.body, 'the focus fell to <body>')
    // (every view a near page's, or a far one the budget keeps)
    for (const w of walk)
      assert(w.pixels * 4 <= budget + w.near * 8e6, `views ${w.views}, near ${w.near}, pixels ${w.pixels}`)
    return { pages: r.pages, walk, focus: focus.page }
  })
}

// ---------------------------------------------------------------- I8 without a browser (text-order.mjs)
/** a reading's text with its white space taken out: what the I8 judge compares */
const plainText = (leaves) => leaves.join('').replace(/\s+/g, '')
/** fixture `name`'s composed document as PDF.js reads it in Node (A and the bundle's add-on), once, and its parts' members */
const nodeDocs = new Map()
/** page n of fixture `name` read without a browser: its own text content, and the reading the composer's text module makes of it
 *  over `page` (the Page the browser's composer committed) */
async function nodeReadingOf(name, n, page) {
  let d = nodeDocs.get(name)
  if (!d) {
    const { lib, options } = await pdfjsNode()
    const b = readBundle(fixtures[name].bundle)
    const A = readFileSync(fixtures[name].pdf)
    const data = new Uint8Array(b.addOn ? Buffer.concat([A, b.addOn]) : A)
    d = { task: lib.getDocument({ ...options, data }), members: membersOfParts(b.parts) }
    d.doc = await d.task.promise
    nodeDocs.set(name, d)
  }
  const p = await d.doc.getPage(n)
  const content = await p.getTextContent({ includeMarkedContent: true })
  const r = await readingOf(content, page, d.members)
  return { leaves: r.leaves, entries: content.items, members: d.members }
}

// ---------------------------------------------------------------- deliverable 4: composing the right pane
const laidShown = (page, n) =>
  waitFor(
    page,
    (n) => window.__h.marks.some((m) => m.what === 'shown' && m.page === n && String(m.key).startsWith('laid:')),
    n,
    20_000,
  )
for (const name of checkedNames) {
  const lab = !!fixtures[name].face
  const target = lab ? 'zh' : 'de'
  await check(`compose: the original at once, then each laid page equal to its Page (${name})`, async () => {
    const { page, context, errors } = await newPage({ dpr: 2 })
    await page.evaluate((u) => window.__h.open(u), indexOf[name].original)
    await waitFor(page, () => window.__h.marks.some((m) => m.what === 'drawn' && m.side === 'right' && m.page === 1))
    const firstOriginal = await page.evaluate(() =>
      window.__h.marks.find((m) => m.what === 'drawn' && m.side === 'right' && m.page === 1),
    )
    const layer = await page.evaluate(([n, t]) => window.__h.layer(n, { target: t }), [name, target])
    const laidPages = await page.evaluate(() =>
      [...window.__h.pages.entries()].filter(([, p]) => p.members.some((m) => m.state === 'laid')).map(([n]) => n),
    )
    const per = []
    for (const n of laidPages.slice(0, lab ? 4 : 8)) {
      await page.evaluate((n) => window.__h.panes.goToPage('right', n), n)
      await laidShown(page, n)
      await page.waitForTimeout(150)
      // (the picture it took the place of may still be on its way out over it, inert: the shot ends that fade)
      const shot = await page
        .locator(`.axt-pane.right .axt-slot[data-page-number="${n}"] > .axt-slot-view:not([inert])`)
        .screenshot({
          animations: 'disabled',
          ...(process.env.AXT_SHOTS ? { path: join(HERE, '.shots', `${name}-p${n}.png`) } : {}),
        })
      const ink = await page.evaluate(([n, png]) => window.__h.overlayInk(n, png), [n, shot.toString('base64')])
      // (the page view's canvas and the crops' canvas: their pixels, the CSS box each is laid out in (before a turn), the turn)
      const grid = await page.evaluate((n) => {
        const slot = document.querySelector(`.axt-pane.right .axt-slot[data-page-number="${n}"]`)
        const of = (c) => {
          if (!c) return null
          const st = getComputedStyle(c)
          return {
            px: [c.width, c.height],
            css: [Number.parseFloat(st.width), Number.parseFloat(st.height)],
            turn: Number(c.dataset.axtTurn ?? 0),
          }
        }
        return {
          view: of(slot?.querySelector('.canvasWrapper > canvas')),
          crops: of(slot?.querySelector('.axt-over > canvas.axt-crops')),
        }
      }, n)
      const text = await page.evaluate((n) => window.__h.textOf(n), n)
      if (process.env.AXT_DEBUG)
        console.log(JSON.stringify({ n, text: text.text.slice(0, 600), laid: text.laid.map((t) => t.slice(0, 40)) }))
      // (I8: the layer's leaf spans, the reading a reader meets, judged by text-order.mjs's judge; and the reading made of the same
      // Page without a browser, by the composer's text module in Node, held equal to it, white space aside)
      const reading = await page.evaluate((n) => window.__h.readingOf(n), n)
      const node = await nodeReadingOf(name, n, reading.page)
      const leaves = SEED === 'i8-reverse' ? [...reading.leaves].reverse() : reading.leaves
      const judged = orderOf(leaves, reading.page, node.members, node.entries)
      per.push({
        n,
        ...ink,
        // (each member's runs of text, in order, in the layer's text: the translation read in reading order)
        textOk: judged.missing === null,
        // (the first member whose translation the layer reads before the one before it; none: in order)
        outOfOrder: judged.outOfOrder,
        sameReading: plainText(reading.leaves) === plainText(node.leaves),
        exactReading: reading.leaves.join('') === node.leaves.join(''),
        copied: text.copied.length,
        grid,
      })
    }
    await context.close()
    assert(!errors.length, errors.join('; '))
    assert(layer.proved, 'the original is not the one the layer was made over')
    for (const x of per) {
      assert(!x.error, x.error)
      // I3: the translations' ink in their regions, on no other ink (lab papers' dumps are painted in another face: reported)
      if (!lab)
        assert(
          x.outside === 0 && x.onInk <= Math.max(4, 0.002 * x.ink),
          `page ${x.n}: ${x.outside} px of ${x.ink} outside its regions, ${x.onInk} on other ink, at ${JSON.stringify(x.where)}`,
        )
      // I4: every element of a laid member an item (none kept in these fixtures but displays)
      if (!lab) assert(x.crops === x.elements, `page ${x.n}: ${x.crops} crops for ${x.elements} elements`)
      // the page view and the crops on one pixel grid, the page's exact scale from its top-left corner: each canvas shown pixel for
      // pixel (its CSS box whole px, its pixels that box at the ratio: a box of a fraction of a px is resampled to the whole px
      // the compositor snaps it to, 1587 px shown in 1588 at the page's right edge), the crops' the page view's
      for (const [k, c] of Object.entries(x.grid).filter(([, c]) => c))
        assert(
          c.css.every((v, i) => Number.isInteger(v) && v * 2 === c.px[i]),
          `page ${x.n}: the ${k} canvas, ${c.px.join('×')} px in ${c.css.join('×')} CSS px at a ratio of 2`,
        )
      // (the crops in the page view's own frame, a turned page's too: its pixels and its box the page view's, nothing turned by
      // CSS, so that a crop's ink stands on the page view's pixel for its place: a canvas drawn upright and turned about its
      // own box stands its frame's fraction of a px off where the page view, cut at its box, puts the same point)
      if (x.grid.crops)
        assert(
          !x.grid.crops.turn &&
            x.grid.crops.px.every((v, i) => v === x.grid.view?.px[i]) &&
            x.grid.crops.css.every((v, i) => v === x.grid.view?.css[i]),
          `page ${x.n}: the crops' canvas ${x.grid.crops.px.join('×')} px in ${x.grid.crops.css.join('×')}${x.grid.crops.turn ? `, turned ${x.grid.crops.turn}` : ''}; the page view's ${x.grid.view?.px.join('×')} in ${x.grid.view?.css.join('×')}`,
        )
      // I8: the text layer reads each laid member's translation, in order; a selection of it copies it; the reading made without
      // a browser is the browser's
      assert(
        x.textOk && x.outOfOrder === null && x.copied > 0,
        `page ${x.n}: the text layer reads ${x.textOk ? `member ${x.outOfOrder} out of order` : 'not every translation'}`,
      )
      assert(x.sameReading, `page ${x.n}: the reading made in Node is not the browser's`)
    }
    return {
      originalPage1Ms: Math.round(firstOriginal.at),
      layer,
      readings: {
        pages: per.length,
        same: per.filter((x) => x.sameReading).length,
        exact: per.filter((x) => x.exactReading).length,
      },
      pages: per.map((x) => ({
        n: x.n,
        ink: x.ink,
        outside: x.outside,
        onInk: x.onInk,
        crops: x.crops,
        cropsGrid: x.grid.crops?.px ?? null,
      })),
    }
  })
}

// A page's own box (its size, its turn, its unit) is known once its page is read, a moment after the paper opens or, over a slow
// link, seconds: until then it stands at page 1's. The left's page view is the one place it is known, and the right's slot asks it
// (panes.ts setUp), so that the two panes hold the same boxes at every moment, whichever way a page came to be read: PDF.js's own
// reading of the page it draws (a jump), or ours of every other. What a reader sees stays where it is as boxes come: the page they
// read, by its top, on each pane (docs/PDF-READER.md §11.7)
/** from now on, every frame until `stop`: whether every page's box is one on both panes, and how far page n's top has moved from
 *  where it stands now on each pane shown (px); the worst of each */
const watchBoxes = (page, n) =>
  page.evaluate((n) => {
    const h = window.__h
    const at = (side) => {
      const c = h.panes.containerOf(side)
      return c.clientWidth
        ? h.panes.pageElement(side, n).getBoundingClientRect().top - c.getBoundingClientRect().top
        : null
    }
    const from = { left: at('left'), right: at('right') }
    const w = { frames: 0, apart: null, out: null, moved: 0, on: true }
    const look = () => {
      w.frames++
      w.out ??= h.outOfBox()
      for (const b of h.boxes())
        if (w.apart === null && b.left?.[0] && b.right?.[0] && b.left.some((x, i) => Math.abs(x - b.right[i]) > 1))
          w.apart = { frame: w.frames, ...b }
      for (const side of ['left', 'right'])
        if (from[side] !== null) w.moved = Math.max(w.moved, Math.abs(at(side) - from[side]))
    }
    const step = () => {
      if (!w.on) return
      look()
      requestAnimationFrame(step)
    }
    requestAnimationFrame(step)
    window.__boxes = {
      stop() {
        w.on = false
        return w
      },
    }
    return from
  }, n)
const watched = async (page, what) => {
  await page.waitForTimeout(250)
  const w = await page.evaluate(() => window.__boxes.stop())
  assert(w.frames > 2, `${what}: ${w.frames} frames watched`)
  assert(!w.apart, `${what}: page ${w.apart?.n} apart: ${JSON.stringify(w.apart)}`)
  assert(!w.out, `${what}: a picture of another size than its page's box: ${JSON.stringify(w.out)}`)
  assert(w.moved <= 1, `${what}: the page read moved ${w.moved} px`)
  return { frames: w.frames, moved: Math.round(w.moved * 100) / 100 }
}
await check(
  'boxes: pages of other sizes, turns, units and crops stand level on both panes at every frame, reached before their boxes are read, zoomed, on one side alone, on a phone, and what is read stays where it is as they come (a document of our own)',
  async () => {
    const { page, context, errors } = await newPage()
    await page.evaluate((u) => window.__h.open(u, { borrow: true, late: true }), BOXES.path)
    await waitFor(page, () => window.__h.marks.some((m) => m.what === 'drawn' && m.side === 'left' && m.page === 1))
    const out = {}
    // (a jump over pages whose boxes are not read: the page gone to read first, as PDF.js draws it, then every other)
    await page.evaluate(() => window.__h.panes.goToPage('left', 9))
    await page.evaluate(() => window.__h.panes.goToPage('right', 9))
    await page.waitForTimeout(400)
    const from = await watchBoxes(page, 9)
    assert(
      Math.abs(from.left) <= 12 && Math.abs(from.right - from.left) <= 1,
      `page 9 gone to: ${JSON.stringify(from)}`,
    )
    await page.evaluate(() => window.__h.letPage(9))
    await waitFor(page, () => window.__h.marks.some((m) => m.what === 'drawn' && m.side === 'left' && m.page === 9))
    out.drawn = await watched(page, 'the page gone to drawn')
    await watchBoxes(page, 9)
    await page.evaluate(() => window.__h.letPage())
    await boxesRead(page)
    out.read = await watched(page, 'the other pages read')
    const turned = await page.evaluate(() =>
      window.__h.boxes().map((b) => [b.n, b.left[0] > b.left[1], window.__h.panes.frameOf('right', b.n).turn]),
    )
    assert(
      turned.every(([n, , turn]) => turn === BOXES.turns[n - 1]) &&
        turned
          .filter(([, wide]) => wide)
          .map(([n]) => n)
          .join() === '2,4,5,9',
      `each page as it is turned: ${JSON.stringify(turned)}`,
    )
    // (then every way the panes are laid again)
    const level = async (what) => {
      const b = await page.evaluate(() => window.__h.boxes())
      assert(sameBoxes(b), `${what}: ${JSON.stringify(b.find((x) => !sameBoxes([x])))}`)
    }
    await level('read')
    for (const z of [1.3, 0.5, 'page-fit', 'page-width']) {
      await page.evaluate((z) => window.__h.panes.zoomTo(z), z)
      await page.waitForTimeout(500)
      await level(`at ${z}`)
    }
    for (const n of [4, 12, 5, 1]) {
      await page.evaluate((n) => window.__h.panes.goToPage('right', n), n)
      await page.waitForTimeout(600)
      await level(`at page ${n}`)
      const tops = await page.evaluate(
        (n) =>
          ['left', 'right'].map(
            (s) =>
              window.__h.panes.pageElement(s, n).getBoundingClientRect().top -
              window.__h.panes.containerOf(s).getBoundingClientRect().top,
          ),
        n,
      )
      assert(Math.abs(tops[0] - tops[1]) <= 1, `page ${n} gone to: its tops ${tops}`)
    }
    await context.close()
    assert(!errors.length, errors.join('; '))
    return out
  },
)
await check(
  'boxes: the translation alone, on a phone too: the pages read though the left never draws, what is read stays, and both sides level once they are shown (a document of our own)',
  async () => {
    const out = {}
    for (const [name, o] of [
      ['desktop', {}],
      ['phone', { viewport: { width: 390, height: 844 }, touch: true, dpr: 3 }],
    ]) {
      const { page, context, errors } = await newPage(o)
      await page.evaluate((u) => window.__h.open(u, { borrow: true, late: true, display: 'translation' }), BOXES.path)
      await waitFor(page, () => window.__h.marks.some((m) => m.what === 'drawn' && m.side === 'right' && m.page === 1))
      const width = await page.evaluate(() => window.__h.panes.containerOf('right').clientWidth)
      assert(width === (o.viewport?.width ?? 1400), `${name}: the pane is ${width} px wide`)
      await page.evaluate(() => window.__h.panes.goToPage('right', 9))
      await page.waitForTimeout(400)
      const from = await watchBoxes(page, 9)
      assert(Math.abs(from.right) <= 12, `${name}: page 9 gone to: ${JSON.stringify(from)}`)
      await page.evaluate(() => window.__h.letPage())
      await boxesRead(page)
      out[name] = await watched(page, name)
      const wide = await page.evaluate(() => {
        const r = window.__h.panes.pageElement('right', 9).getBoundingClientRect()
        return r.width > r.height
      })
      assert(wide, `${name}: page 9 stands upright`)
      await page.evaluate(() => window.__h.panes.setNarrow(false, { display: 'bilingual' }))
      await page.waitForTimeout(700)
      const b = await page.evaluate(() => window.__h.boxes())
      assert(sameBoxes(b), `${name}, both sides shown: ${JSON.stringify(b.find((x) => !sameBoxes([x])))}`)
      await context.close()
      assert(!errors.length, errors.join('; '))
    }
    return out
  },
)

/** the panes over BOXES in `display`, its pages after the first read as the check lets them; `read`: every one read */
const openBoxes = async (display, { read = false, byScript = false } = {}) => {
  const p = await newPage()
  // (the panes brought level by script, as where the browser has no ScrollTimeline)
  if (byScript) await p.page.evaluate(() => delete window.ScrollTimeline)
  await p.page.evaluate(({ u, display }) => window.__h.open(u, { borrow: true, late: true, display }), {
    u: BOXES.path,
    display,
  })
  await waitFor(p.page, () => window.__h.marks.some((m) => m.what === 'drawn' && m.page === 1))
  if (read) {
    await p.page.evaluate(() => window.__h.letPage())
    await boxesRead(p.page)
  }
  return p
}
/** pages 2 to 11 read, the last held: one page of a paper that is slow to come keeps no other back */
const letAllButLast = (page) =>
  page.evaluate(() => {
    for (let n = 2; n < 12; n++) window.__h.letPage(n)
  })
await check(
  'boxes: a page read has its own box at once, whatever other page is still to come: its picture in its box, the next page below it, on one side and on both (a document of our own, one page of it held back)',
  async () => {
    const out = {}
    for (const display of ['translation', 'original', 'bilingual']) {
      const { page, context, errors } = await openBoxes(display)
      const side = display === 'original' ? 'left' : 'right'
      await page.evaluate((side) => window.__h.panes.goToPage(side, 3), side)
      await letAllButLast(page)
      await waitFor(
        page,
        (side) => window.__h.marks.some((m) => m.what === 'drawn' && m.side === side && m.page === 3),
        side,
      )
      await watchBoxes(page, 3)
      await page.waitForTimeout(300)
      // (to its foot: the next page begins where its picture ends)
      const at = await page.evaluate((side) => {
        const { panes } = window.__h
        const el = (n) => panes.pageElement(side, n).getBoundingClientRect()
        const canvas = panes.pageElement(side, 3).querySelector('canvas').getBoundingClientRect()
        return { tall: canvas.height / canvas.width, foot: canvas.bottom, next: el(4).top }
      }, side)
      assert(Math.abs(at.tall - 1292 / 612) < 0.01, `${display}: page 3's picture: ${JSON.stringify(at)}`)
      assert(at.next >= at.foot - 1, `${display}: page 4 lies over page 3: ${JSON.stringify(at)}`)
      out[display] = await watched(page, display)
      await context.close()
      assert(!errors.length, errors.join('; '))
    }
    return out
  },
)
/** a jump of each kind to a place inside page `n` of BOXES, made on `side`; `tops`, where the page's top and its left stand then */
const jumpInto = (page, side, kind, n = 3) =>
  page.evaluate(
    ({ side, kind, n }) => {
      const { panes } = window.__h
      if (kind === 'point') panes.goTo({ page: n, dest: [n - 1, { name: 'XYZ' }, 155, 590, null] }, { side, room: 72 })
      if (kind === 'box') panes.goToRect([n, 155, 560, 175, 590])
      if (kind === 'place') panes.goToPlace({ side, page: n, at: 0.64 })
      if (kind === 'back') panes.putAt({ page: n, at: 0.64 })
    },
    { side, kind, n },
  )
const placeOf = async (page, side, n = 3) => {
  await page.waitForTimeout(350)
  return page.evaluate(
    ({ side, n }) => {
      const { panes } = window.__h
      const a = panes.pageElement(side, n).getBoundingClientRect(),
        b = panes.containerOf(side).getBoundingClientRect()
      return [a.top - b.top, a.left - b.left]
    },
    { side, n },
  )
}
const near = (a, b) => a.every((x, i) => Math.abs(x - b[i]) <= 1)
await check(
  'boxes: a place inside a page is gone to by its own box: a link, a rectangle and a place land where they do with every page read, on one side and on both, the page read already or read for the jump; a wheel, another jump or another paper meanwhile calls it off (a document of our own, one page of it held back)',
  async () => {
    const out = {}
    for (const display of ['translation', 'original', 'bilingual']) {
      const side = display === 'original' ? 'left' : 'right'
      const all = await openBoxes(display, { read: true })
      const late = await openBoxes(display)
      await letAllButLast(late.page)
      await late.page.waitForTimeout(300)
      for (const kind of ['point', 'box', 'place'])
        for (const n of [3, 9]) {
          await jumpInto(all.page, side, kind, n)
          await jumpInto(late.page, side, kind, n)
          const [want, got] = [await placeOf(all.page, side, n), await placeOf(late.page, side, n)]
          assert(near(want, got), `${display}, ${kind} on page ${n}: ${got} for ${want}`)
          out[`${display} ${kind} ${n}`] = got.map(Math.round)
        }
      // (page 12 is held: a jump into it waits for it, and moves nothing until then)
      const before = await placeOf(late.page, side)
      await jumpInto(late.page, side, 'point', 12)
      assert(near(await placeOf(late.page, side), before), `${display}: moved before the page is read`)
      await jumpInto(all.page, side, 'point', 12)
      await late.page.evaluate(() => window.__h.letPage())
      await boxesRead(late.page)
      const [want, got] = [await placeOf(all.page, side, 12), await placeOf(late.page, side, 12)]
      assert(near(want, got), `${display}, a link to the page held: ${got} for ${want}`)
      for (const p of [all, late]) {
        await p.context.close()
        assert(!p.errors.length, p.errors.join('; '))
      }
      // (called off: by a wheel, by another jump, by the paper let go)
      const { page, context, errors } = await openBoxes(display)
      await jumpInto(page, side, 'point', 5)
      await page.mouse.move(side === 'left' ? 300 : 1100, 500)
      await page.mouse.wheel(0, 60)
      await page.waitForTimeout(300)
      const wheeled = await placeOf(page, side, 1)
      await page.evaluate(() => window.__h.letPage(5))
      assert(near(await placeOf(page, side, 1), wheeled), `${display}: gone to though the reader had scrolled on`)
      await jumpInto(page, side, 'point', 9)
      await page.evaluate((side) => window.__h.panes.goToPage(side, 6), side)
      const typed = await placeOf(page, side, 6)
      await page.evaluate(() => window.__h.letPage(9))
      assert(near(await placeOf(page, side, 6), typed), `${display}: gone to though the reader had gone elsewhere`)
      // (the reader put back at a place, as another language does: at once, and by the page's own box once it is read)
      await jumpInto(page, side, 'back', 3)
      await page.evaluate(() => window.__h.letPage(3))
      const put = await placeOf(page, side, 3)
      await jumpInto(page, side, 'back', 3)
      const again = await placeOf(page, side, 3)
      assert(near(again, put), `${display}: put back at ${put} for ${again}`)
      await context.close()
      assert(!errors.length, errors.join('; '))
    }
    return out
  },
)
await check(
  "boxes: on a page turned in its file a link's point stands at the view's top and left on both sides, both its numbers read together (a document of our own)",
  async () => {
    const out = {}
    for (const n of [2, 5, 6, 9]) {
      const { page, context, errors } = await openBoxes('bilingual', { read: true })
      for (const side of ['left', 'right']) {
        await page.evaluate(
          ({ side, n }) =>
            window.__h.panes.goTo({ page: n, dest: [n - 1, { name: 'XYZ' }, 155, 590, 2] }, { side, room: 20 }),
          { side, n },
        )
        await page.waitForTimeout(500)
        const at = await page.evaluate(
          ({ side, n }) => {
            const { panes } = window.__h
            const c = panes.containerOf(side).getBoundingClientRect(),
              r = panes.pageElement(side, n).getBoundingClientRect(),
              p = panes.boxOf(side, n, [155, 590, 155, 590])
            return [r.left + p.left - c.left, r.top + p.top - c.top]
          },
          { side, n },
        )
        assert(Math.abs(at[0]) <= 12 && Math.abs(at[1] - 20) <= 12, `page ${n}, ${side}: its point at ${at}`)
        out[`${n} ${side}`] = at.map(Math.round)
      }
      await context.close()
      assert(!errors.length, errors.join('; '))
    }
    return out
  },
)
await check(
  'boxes: a page of a paper let go, read and drawn late, is told as no page of the paper that took its place, and holds none of it (two documents of our own)',
  async () => {
    const { page, context, errors } = await openBoxes('bilingual')
    await page.evaluate(() => window.__h.panes.goToPage('left', 9))
    await page.waitForTimeout(400)
    await page.evaluate(async (u) => {
      const h = window.__h
      const doc = await h.kit.lib.getDocument({
        ...h.kit.options('original'),
        url: new URL(u, location.href).href,
        verbosity: 0,
      }).promise
      const get = doc.getPage.bind(doc)
      doc.getPage = (n) => (n === 1 ? get(1) : new Promise(() => {}))
      window.__old = new WeakRef(h.panes.leftViewer.getPageView(8))
      await h.panes.open(doc)
      h.marks.length = 0
      h.letPage(9)
    }, BOXES.path)
    await page.waitForTimeout(600)
    const told = await page.evaluate(() =>
      window.__h.marks.filter((m) => m.what === 'drawn').map((m) => [m.side, m.page]),
    )
    assert(!told.some(([, n]) => n === 9), `told drawn: ${JSON.stringify(told)}`)
    const turn = await page.evaluate(() => window.__h.panes.frameOf('left', 9).turn)
    assert(turn === 0, `the page not read stands turned by ${turn}`)
    await context.close()
    assert(!errors.length, errors.join('; '))
    return { told }
  },
)

/** the pane not read on its way to the other's place, which is told: on the compositor a glide; by script a spring, where the
 *  browser has no ScrollTimeline (Firefox). `n`: that page read in the same task */
async function onItsWay(page, n) {
  const on = await page.evaluate(async (n) => {
    const h = window.__h
    const end = performance.now() + 5000
    const now = () => h.panes.follower.motion()
    while (now() !== 'glide' && now() !== 'spring') {
      if (performance.now() > end) return `none in 5 s, the motion ${now()}`
      await new Promise((f) => requestAnimationFrame(f))
    }
    const seen = now()
    if (n) h.letPage(n)
    return seen
  }, n)
  assert(on === 'glide' || on === 'spring', `waited for the left to glide to the right's place: ${on}`)
  return on
}
await check(
  'boxes: a page that comes while one side glides to where the other is, on the compositor or by script, leaves both at one place; with the sides scrolled apart each stays at its own (a document of our own)',
  async () => {
    const out = []
    for (const byScript of [false, true]) {
      const { page, context, errors } = await openBoxes('bilingual', { byScript })
      const places = () =>
        page.evaluate(() => {
          const { panes } = window.__h
          return ['left', 'right'].map((side) => {
            const n = panes.reading(side).page
            const top = panes.pageElement(side, n).getBoundingClientRect().top
            return [n, Math.round(top - panes.containerOf(side).getBoundingClientRect().top)]
          })
        })
      const same = (a, b) => a[0] === b[0] && Math.abs(a[1] - b[1]) <= 1
      await page.evaluate(() => {
        const { panes } = window.__h
        panes.setSync(false)
        panes.goToPage('left', 4)
        panes.goToPage('right', 11)
      })
      await page.waitForTimeout(300)
      const apart = await places()
      await page.evaluate(() => window.__h.letPage(3))
      await page.waitForTimeout(300)
      const still = await places()
      assert(
        apart[0][0] !== apart[1][0] && apart.every((x, i) => same(x, still[i])),
        `apart: ${JSON.stringify(still)} for ${JSON.stringify(apart)}`,
      )
      // (together again: the left comes to the right's place once the wheel rests, and page 2 comes on its way)
      await page.evaluate(() => window.__h.panes.setSync(true))
      await page.mouse.move(1100, 500)
      await page.mouse.wheel(0, 40)
      const on = await onItsWay(page, 2)
      await waitFor(page, () => !!window.__h.panes.leftViewer.getPageView(1).pdfPage)
      await page.waitForTimeout(900)
      const met = await places()
      assert(same(met[0], met[1]) && met[1][0] === apart[1][0], `met: ${JSON.stringify(met)}`)
      await page.evaluate(() => window.__h.letPage())
      await boxesRead(page)
      await page.waitForTimeout(900)
      const read = await places()
      assert(same(read[0], read[1]) && same(read[1], met[1]), `every page read: ${JSON.stringify(read)}`)
      await context.close()
      assert(!errors.length, errors.join('; '))
      out.push({ on, apart, met })
    }
    return out
  },
)
await check(
  'boxes: a link to a page as a whole, pressed, shows that page from its top, a page turned on its side or on its head too (a document of our own)',
  async () => {
    const out = {}
    for (const display of ['translation', 'original']) {
      const side = display === 'original' ? 'left' : 'right'
      const { page, context, errors } = await openBoxes(display, { read: true })
      const topOf = (n) =>
        page.evaluate(
          ({ side, n }) => {
            const { panes } = window.__h
            return (
              panes.pageElement(side, n).getBoundingClientRect().top -
              panes.containerOf(side).getBoundingClientRect().top
            )
          },
          { side, n },
        )
      for (const [i, [n, dest]] of BOXES.whole.entries()) {
        await page.evaluate((side) => window.__h.panes.goToPage(side, 1), side)
        // (a press on the left goes by the reader's one jump, which these panes alone have not: gone to as it does)
        if (side === 'right') await page.locator('.axt-pane.right .annotationLayer a').nth(i).click()
        else
          await page.evaluate(
            ({ n, name }) =>
              window.__h.panes.goTo(
                { page: n, dest: [n - 1, { name }, ...(name === 'XYZ' ? [null, null, null] : [])] },
                { side: 'left', room: 72 },
              ),
            { n, name: /^\/(\w+)/.exec(dest)[1] },
          )
        await page.waitForTimeout(500)
        const top = await topOf(n)
        assert(Math.abs(top) <= 12, `${display}, page ${n} ${dest}: its top at ${top}`)
        out[`${side} ${n} ${dest}`] = Math.round(top)
      }
      await context.close()
      assert(!errors.length, errors.join('; '))
    }
    return out
  },
)
await check(
  "boxes: a point that leaves one of its numbers out lands at one place on both sides, in view, whichever way its page is turned; on a page not turned, at PDF.js's own (a document of our own)",
  async () => {
    const { page, context, errors } = await openBoxes('bilingual', { read: true })
    const rows = await page.evaluate(() => {
      const { panes } = window.__h
      const rows = {}
      panes.setSync(false)
      for (const [n, turn] of [
        [8, 0],
        [9, 90],
        [6, 180],
        [5, 270],
      ])
        for (const at of [
          ['FitH', 590],
          ['FitV', 155],
          ['XYZ', 155, null, null],
          ['XYZ', null, 590, null],
        ]) {
          const dest = [n - 1, { name: at[0] }, ...at.slice(1)]
          const landed = (side, go) => {
            const c = panes.containerOf(side)
            panes.goToPage(side, 1)
            c.scrollLeft = 172
            go()
            const p = panes.pageElement(side, n).getBoundingClientRect(),
              v = c.getBoundingClientRect()
            return [p.left - v.left, p.top - v.top, Math.min(p.bottom, v.bottom) - Math.max(p.top, v.top)].map(
              Math.round,
            )
          }
          panes.zoomTo(2.5)
          const row = ['left', 'right'].map((side) =>
            landed(side, () => panes.goTo({ page: n, dest }, { side, keyboard: false, room: 0 })),
          )
          // (at the zoom the jumps have taken)
          if (!turn)
            row.push(
              landed('left', () =>
                panes.leftViewer.scrollPageIntoView({ pageNumber: n, destArray: dest, ignoreDestinationZoom: true }),
              ),
            )
          rows[`${turn} ${at.join(' ')}`] = row
        }
      return rows
    })
    const wrong = Object.entries(rows).filter(
      ([, [one, ...others]]) => one[2] < 100 || others.some((o) => o.some((v, i) => Math.abs(v - one[i]) > 1)),
    )
    assert(
      !wrong.length,
      `${wrong.length} of ${Object.keys(rows).length}: ${JSON.stringify(Object.fromEntries(wrong))}`,
    )
    await context.close()
    assert(!errors.length, errors.join('; '))
    return Object.fromEntries(Object.entries(rows).map(([k, [one]]) => [k, one]))
  },
)
await check(
  'boxes: laid again, for a page that comes at rest or a window made lower while one side is on its way to the other, the panes take the next step together, on the compositor or by script (a document of our own)',
  async () => {
    const out = {}
    for (const byScript of [false, true])
      for (const act of ['page', 'height']) {
        const { page, context, errors } = await openBoxes('bilingual', { byScript })
        await page.evaluate(
          (from) => {
            const { panes, letPage } = window.__h
            for (let n = 3; n <= 12; n++) letPage(n)
            panes.setSync(false)
            panes.goToPage('left', from)
            panes.goToPage('right', 8)
          },
          act === 'page' ? 8 : 4,
        )
        await page.waitForTimeout(300)
        await page.evaluate(() => window.__h.panes.setSync(true))
        await page.mouse.move(1100, 500)
        await page.mouse.wheel(0, 40)
        if (act === 'height') {
          await onItsWay(page)
          await page.setViewportSize({ width: 1400, height: 888 })
        } else {
          await page.waitForTimeout(700)
          await page.evaluate(() => window.__h.letPage(2))
        }
        await page.waitForTimeout(700)
        // (how far the left stands from level two frames after the step, 150 ms before the pair is levelled by itself)
        const step = page.evaluate(async () => {
          const { panes } = window.__h
          const c = panes.containerOf('right')
          const frame = () => new Promise((f) => requestAnimationFrame(f))
          const [from, end] = [c.scrollTop, performance.now() + 5000]
          const before = panes.probe().levelError
          while (c.scrollTop - from < 125 && performance.now() < end) await frame()
          await frame()
          await frame()
          return { before, by: c.scrollTop - from, after: panes.probe().levelError }
        })
        await page.mouse.wheel(0, 126)
        const { before, by, after } = await step
        const key = `${byScript ? 'script' : 'compositor'} ${act}`
        out[key] = [before, by, after].map(Math.round)
        assert(by >= 125 && Math.abs(before) <= 1 && Math.abs(after) <= 2, `${key}: ${JSON.stringify(out)}`)
        await context.close()
        assert(!errors.length, errors.join('; '))
      }
    return out
  },
)

// A laid page gone far is kept off the view within the budget (stack.ts goFar, docs/PDF-READER.md §11.8 "No flash coming back"):
// its drawing held out of the layout tree while it is kept (`data-axt-kept`), so that no relayout of the document walks it (a
// face added to the document re-lays every text node laid out: verification/reader-perf.md §1), its slot keeping its box; and
// put back as it was as the page comes near: no new drawing, the same pixels on the page's grid, the pane's scroll height never
// moved. Kept, it holds one bitmap, its page view's: its crops canvas let go and a copy of its crops' box kept off the
// document, drawn back in the task it returns (§11.8 "A kept page holds one bitmap"). A pane a third of a page high: page 1 is
// far (past one pane's height) once the pane is at its end.
await check(
  'stack: a far laid page kept out of the layout tree, back pixel for pixel, the scroll height unmoved (s1-columns)',
  async () => {
    const { page, context, errors } = await newPage({ dpr: 2, viewport: { width: 1400, height: 300 } })
    await page.evaluate((u) => window.__h.open(u), indexOf['s1-columns'].original)
    await waitFor(page, () => window.__h.marks.some((m) => m.what === 'drawn' && m.side === 'right' && m.page === 1))
    await page.evaluate(() => window.__h.layer('s1-columns'))
    await laidShown(page, 1)
    await boxesRead(page)
    const slot = '.axt-pane.right .axt-slot[data-page-number="1"]'
    const state = () =>
      page.evaluate((sel) => {
        const s = document.querySelector(sel)
        const pane = document.querySelector('.axt-pane.right')
        const holder = s?.querySelector(':scope > .axt-slot-view')
        const p = window.__h.panes.probe()
        const crops = s?.querySelector('.axt-over > canvas.axt-crops')
        const view = s?.querySelector('.canvasWrapper > canvas')
        return {
          kept: !!s?.hasAttribute('data-axt-kept'),
          boxes: holder ? holder.getClientRects().length : -1,
          height: pane.scrollHeight,
          made: p['right.made'],
          restored: p['right.restored'],
          keptN: p['right.kept'],
          agains: p['right.agains'],
          keptPx: p['right.keptPixels'],
          // (its crops canvas's bitmap, and the box of its crops a copy holds while the page is away)
          crops: crops ? [crops.width, crops.height] : null,
          away: crops?.dataset.axtAway?.split(',').map(Number) ?? null,
          viewPx: view ? view.width * view.height : 0,
        }
      }, slot)
    /** page 1's crops canvas: its size and its pixels' digest, every channel (FNV-1a over getImageData) */
    const cropsOf = () =>
      page.evaluate((sel) => {
        const c = document.querySelector(`${sel} .axt-over > canvas.axt-crops`)
        if (!c?.width || !c.height) return null
        const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data
        let h = 2166136261
        for (let i = 0; i < d.length; i++) h = Math.imul(h ^ d[i], 16777619)
        return [c.width, c.height, h >>> 0]
      }, slot)
    const toTop = () => page.evaluate(() => (document.querySelector('.axt-pane.right').scrollTop = 0))
    // (no pointer moved in this check: nothing lit on either pane)
    await toTop()
    await page.waitForTimeout(300)
    const before = await page.locator(`${slot} > .axt-slot-view`).screenshot({ animations: 'disabled' })
    const s0 = await state()
    const crops0 = await cropsOf()
    await page.evaluate(() => {
      const p = document.querySelector('.axt-pane.right')
      p.scrollTop = p.scrollHeight
    })
    await waitFor(page, () => !window.__h.panes.right.near(1))
    await page.waitForTimeout(300)
    const s1 = await state()
    // (the jump back: in the frame that draws it, page 1's drawing already in the layout tree. A callback asked from the jump's
    // scroll event runs in that frame before its layout and paint, after the stack's own, asked from the same event earlier)
    // (and its crops canvas in that frame: the page-sized canvas again, its pixels the ones it held before it went far)
    const jump = await page.evaluate(
      (sel) =>
        new Promise((done) => {
          const p = document.querySelector('.axt-pane.right')
          p.addEventListener(
            'scroll',
            () =>
              requestAnimationFrame(() => {
                const c = document.querySelector(`${sel} .axt-over > canvas.axt-crops`)
                let crops = null
                if (c?.width && c.height) {
                  const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data
                  let h = 2166136261
                  for (let i = 0; i < d.length; i++) h = Math.imul(h ^ d[i], 16777619)
                  crops = [c.width, c.height, h >>> 0]
                }
                done({ kept: document.querySelector(sel).hasAttribute('data-axt-kept'), crops })
              }),
            { once: true },
          )
          p.scrollTop = 0
        }),
      slot,
    )
    const inJumpFrame = jump.kept
    await waitFor(page, () => window.__h.panes.right.near(1))
    await page.waitForTimeout(300)
    const s2 = await state()
    const after = await page.locator(`${slot} > .axt-slot-view`).screenshot({ animations: 'disabled' })
    // (a zoom while it is far: what changed while it was out is laid out as it comes back, its overlay in its slot's box at the
    // new scale, its page view drawn again at it)
    await page.evaluate(() => {
      const p = document.querySelector('.axt-pane.right')
      p.scrollTop = p.scrollHeight
    })
    await waitFor(page, () => !window.__h.panes.right.near(1))
    const s3 = await state()
    // (the moment it goes back into the layout tree, whenever that is (the zoom may bring it near): its crops canvas then,
    // before any frame is drawn of it)
    await page.evaluate((sel) => {
      const s = document.querySelector(sel)
      window.__backAt = null
      new MutationObserver((_, o) => {
        if (s.hasAttribute('data-axt-kept')) return
        const c = s.querySelector('.axt-over > canvas.axt-crops')
        window.__backAt = c ? [c.width, c.height] : null
        o.disconnect()
      }).observe(s, { attributes: true, attributeFilter: ['data-axt-kept'] })
    }, slot)
    await page.evaluate(() => window.__h.panes.zoomBy(1.25))
    await page.waitForTimeout(800)
    const zoomed = await page.evaluate(() => window.__h.panes.scale)
    await toTop()
    await waitFor(
      page,
      (z) =>
        window.__h.marks.some(
          (m) => m.what === 'drawn' && m.side === 'right' && m.page === 1 && Math.abs(m.scale - z) < 1e-6,
        ),
      zoomed,
    )
    await page.waitForTimeout(300)
    const s4 = await state()
    const backAt = await page.evaluate(() => window.__backAt)
    const z = await page.evaluate((sel) => {
      const s = document.querySelector(sel)
      const r = (e) => {
        const b = e?.getBoundingClientRect()
        return b ? [b.width, b.height].map((v) => Math.round(v * 100) / 100) : null
      }
      return {
        kept: s.hasAttribute('data-axt-kept'),
        slot: r(s),
        holder: r(s.querySelector(':scope > .axt-slot-view')),
        svg: r(s.querySelector('.axt-over > svg')),
      }
    }, slot)
    await context.close()
    assert(!errors.length, errors.join('; '))
    assert(!s0.kept && s0.boxes > 0, `page 1 in view: ${JSON.stringify(s0)}`)
    assert(s1.kept && s1.keptN >= 1, `page 1 far but not kept: ${JSON.stringify(s1)}`)
    assert(s1.boxes === 0, `page 1 far and kept, its drawing still laid out (${s1.boxes} boxes)`)
    assert(
      s0.height === s1.height && s1.height === s2.height,
      `the pane's scroll height moved: ${s0.height}, ${s1.height}, ${s2.height}`,
    )
    assert(
      !s2.kept && s2.boxes > 0 && s2.made === s1.made && s2.restored > s1.restored,
      `page 1 back: ${JSON.stringify({ far: s1, back: s2 })}`,
    )
    assert(inJumpFrame === false, 'page 1 still out of the layout tree in the frame that draws the jump back to it')
    // (Q7: a far kept page holds one bitmap, its page view's, and a copy of its crops' box; the budget counts both)
    assert(
      crops0 && s1.crops?.[0] * s1.crops?.[1] === 0 && s1.away?.length === 4,
      `page 1 far and kept: its crops canvas ${JSON.stringify(s1.crops)} (near ${JSON.stringify(crops0)}), its copy ${JSON.stringify(s1.away)}`,
    )
    assert(
      s1.keptN === 1 && s1.keptPx === s1.viewPx + s1.away[2] * s1.away[3],
      `page 1 kept: the budget counts ${s1.keptPx} px for its page view's ${s1.viewPx} and its copy's ${JSON.stringify(s1.away)}`,
    )
    // (back in the jump's own frame with the crops it held, pixel for pixel with alpha, from the copy: no crop render)
    assert(
      JSON.stringify(jump.crops) === JSON.stringify(crops0) && s2.agains === s1.agains,
      `page 1 back: its crops canvas in the jump's frame ${JSON.stringify(jump.crops)}, before it went far ${JSON.stringify(crops0)}; crops drawn again ${s1.agains} -> ${s2.agains}`,
    )
    // (a zoom while it was far: no copy fits; its crops drawn again at the new scale before it goes back into the layout tree)
    assert(
      backAt?.[0] > 0 && s3.away?.length === 4 && backAt[0] !== crops0[0] && s4.agains > s3.agains,
      `page 1 back after a zoom while far: its crops canvas as it went back into the layout tree ${JSON.stringify(backAt)} (the grid before ${crops0?.slice(0, 2)}); crops drawn again ${s3.agains} -> ${s4.agains}`,
    )
    assert(before.equals(after), 'page 1 back is not the same pixels as before it went far')
    const near = (a, b) => a && b && a.every((v, i) => Math.abs(v - b[i]) <= 1)
    assert(
      !z.kept && near(z.holder, z.slot) && near(z.svg, z.slot) && z.slot[0] > 0,
      `page 1 back after a zoom while far: ${JSON.stringify(z)}`,
    )
    return {
      height: s0.height,
      made: s2.made,
      restored: s2.restored,
      bytes: after.length,
      copy: s1.away,
      zoomed: { scale: zoomed, ...z, back: backAt, agains: [s3.agains, s4.agains] },
    }
  },
)

// ---------------------------------------------------------------- the links of a page laid by the reader's own typesetter
/** the fates of a part's link that draw it (packages/typeset lay/links.ts LinkFate: at its box, or moved with what it is over);
 *  `unmatched`, `unplaced`, `targets`, `off` drop it, `away` is another page's */
const DRAWN_FATES = ['free', 'unlaid', 'kept', 'crop', 'text', 'pair', 'whole']
/** page n's links as the reader's own typesetter made them: each part link of the page with its fate, the fates' lay against
 *  the committed page (one lay), an anchor each record; what is wrong, a sentence each */
async function typesetLinks(page, n) {
  const f = await page.evaluate((n) => window.__h.linkFatesOf(n), n)
  const anchors = await page.evaluate((n) => window.__h.linksOf(n), n)
  const wrong = []
  if (!f) return { f, anchors, here: [], wrong: [`page ${n}: no lay of its part`] }
  const here = f.links.filter((l) => l.page === n)
  for (const l of here)
    if (!DRAWN_FATES.includes(l.fate))
      wrong.push(`page ${n}: the link to ${JSON.stringify(l.to)} owned by ${JSON.stringify(l.owner)} ${l.fate}`)
  if (JSON.stringify(f.laid) !== JSON.stringify(f.committed))
    wrong.push(
      `page ${n}: the fates' lay ${JSON.stringify(f.laid)} is not the committed ${JSON.stringify(f.committed)}`,
    )
  if (anchors.length !== (f.committed?.length ?? -1) || (f.committed?.length ?? 0) < here.length)
    wrong.push(`page ${n}: ${here.length} links, ${f.committed?.length} records, ${anchors.length} anchors`)
  return { f, anchors, here, wrong }
}
await check(
  "compose: a laid page's links through the reader's own typesetter, every part link drawn by its fate and an anchor each: out of the paper through the host, inside it on the right, one no member owns at its own box (s1-columns)",
  async () => {
    if (!siteHas) return { skipped: siteNone }
    const { page, context, errors } = await newPage()
    await page.evaluate((u) => window.__h.open(u), indexOf['s1-columns'].original)
    await page.evaluate(() => window.__h.layer('s1-columns', { typeset: true }))
    await laidShown(page, 1)
    const p1 = await typesetLinks(page, 1)
    const ext = p1.anchors.find((l) => l.href === 'https://example.invalid/reader'),
      inner = p1.anchors.find((l) => l.href?.startsWith('#'))
    if (ext) await page.mouse.click(ext.rect.x + ext.rect.width / 2, ext.rect.y + ext.rect.height / 2)
    const before = await page.evaluate(() => document.querySelector('.axt-pane.right').scrollTop)
    if (inner) await page.mouse.click(inner.rect.x + inner.rect.width / 2, inner.rect.y + inner.rect.height / 2)
    // (a document this short ends before page 2 can stand at the top: the jump brings it into view. The jump is the pane's move
    // from where it stood: page 2 in view and the pane scrolled were both so before the click, and the reads of page 2 that
    // followed a late jump read it before the move, 642 px and 78 px from where it was then, 2026-11-13)
    const jumped = inner
      ? await waitFor(
          page,
          (y) => window.__h.panes.right.inView(2) && document.querySelector('.axt-pane.right').scrollTop !== y,
          before,
        ).then(
          () => true,
          () => false,
        )
      : false
    // (page 2: the figure's link, which no member owns, at its own box on A)
    const shown2 = await laidShown(page, 2).then(
      () => true,
      () => false,
    )
    const p2 = shown2 ? await typesetLinks(page, 2) : { f: null, anchors: [], here: [], wrong: ['page 2 not laid'] }
    const free = p2.here.find((l) => l.owner === null)
    const rec = free && (p2.f.committed ?? []).findIndex(([, to]) => JSON.stringify(to) === JSON.stringify(free.to))
    const boxes2 = shown2 ? await page.evaluate(() => window.__h.linkBoxesOf(2)) : []
    const freeA = free && p2.anchors.find((l) => l.href === free.to.url)
    const near = (a, b) => !!a && !!b && ['x', 'y', 'width', 'height'].every((k) => Math.abs(a[k] - b[k]) <= 1)
    if (freeA) await page.mouse.click(freeA.rect.x + freeA.rect.width / 2, freeA.rect.y + freeA.rect.height / 2)
    const external = await page.evaluate(() => window.__h.external)
    await context.close()
    assert(!errors.length, errors.join('; '))
    const wrong = [...p1.wrong, ...p2.wrong]
    assert(!wrong.length, wrong.join('; '))
    assert(ext && inner, `page 1's anchors ${JSON.stringify(p1.anchors)}`)
    assert(jumped, `the link inside the paper ${JSON.stringify(inner)} did not bring page 2 into view`)
    assert(
      free?.fate === 'free' && rec >= 0 && JSON.stringify(p2.f.committed[rec][0]) === JSON.stringify(free.box),
      `the link no member owns ${JSON.stringify(free)} not at its box: ${JSON.stringify(p2.f?.committed)}`,
    )
    assert(
      near(freeA?.rect, boxes2[rec]),
      `its anchor ${JSON.stringify(freeA?.rect)} against its box ${JSON.stringify(boxes2[rec])}`,
    )
    assert(
      JSON.stringify(external) === JSON.stringify(['https://example.invalid/reader', 'https://example.invalid/figure']),
      `opened ${JSON.stringify(external)}`,
    )
    return {
      fates: [...p1.here, ...p2.here].map((l) => l.fate),
      anchors: [p1.anchors.length, p2.anchors.length],
      external,
    }
  },
)
await check(
  "compose: a turned page's link through the reader's own typesetter, drawn by its fate, an anchor over its box, out of the paper through the host (s3-turned)",
  async () => {
    if (!siteHas) return { skipped: siteNone }
    const { page, context, errors } = await newPage()
    await page.evaluate((u) => window.__h.open(u), indexOf['s3-turned'].original)
    await page.evaluate(() => window.__h.layer('s3-turned', { typeset: true }))
    await laidShown(page, 1)
    const p1 = await typesetLinks(page, 1)
    const boxes = await page.evaluate(() => window.__h.linkBoxesOf(1))
    const a = p1.anchors.find((l) => l.href === 'https://example.invalid/turned')
    if (a) await page.mouse.click(a.rect.x + a.rect.width / 2, a.rect.y + a.rect.height / 2)
    const external = await page.evaluate(() => window.__h.external)
    await context.close()
    assert(!errors.length, errors.join('; '))
    assert(!p1.wrong.length, p1.wrong.join('; '))
    const near = (x, y) => !!x && !!y && ['x', 'y', 'width', 'height'].every((k) => Math.abs(x[k] - y[k]) <= 1)
    assert(
      a && boxes.length === 1 && near(a.rect, boxes[0]),
      `the turned page's link ${JSON.stringify(a?.rect)} against its box ${JSON.stringify(boxes)}`,
    )
    assert(external.includes('https://example.invalid/turned'), `a click on it opened ${JSON.stringify(external)}`)
    return { fates: p1.here.map((l) => l.fate), anchors: p1.anchors.length }
  },
)
await check(
  "compose: links over bare words of a unit's text through the reader's own typesetter (no group, no element: a PDF's annotation no command of the source writes), each over its own characters where they stand in the drawn text once, as whole words, dropped where they stand twice or nowhere; two of one paragraph each over its own; an author's name with the names option on (s5-bare, PDF-READER §11.9)",
  async () => {
    if (!siteHas) return { skipped: siteNone }
    const ON = { figures: true, tables: true, heads: true, references: true, names: true }
    const { page, context, errors } = await newPage()
    await page.evaluate((u) => window.__h.open(u), indexOf['s5-bare'].original)
    await page.evaluate((c) => window.__h.layer('s5-bare', { typeset: true, classes: c }), ON)
    await laidShown(page, 1)
    const f = await page.evaluate(([n, c]) => window.__h.linkFatesOf(n, c), [1, ON])
    const anchors = await page.evaluate((n) => window.__h.linksOf(n), 1)
    await context.close()
    assert(!errors.length, errors.join('; '))
    // (each link's fate by its address, and the name its anchor carries: the characters drawn under it)
    const want = [
      ['https://example.invalid/abs/2600.00007', 'text', 'id:2600.00007'],
      ['https://example.invalid/abs/2600.00008', 'unmatched', null],
      ['https://example.invalid/abs/2600.00009', 'text', 'id:2600.00009'],
      ['https://example.invalid/abs/2600.00010', 'text', 'id:2600.00010'],
      ['https://example.invalid/handle', 'unmatched', null],
      ['https://example.invalid/orcid/ann-lee', 'text', 'Lee'],
    ]
    const got = (f?.links ?? [])
      .map((l) => [l.to.url, l.fate, anchors.find((a) => a.href === l.to.url)?.name ?? null])
      .sort((a, b) => (a[0] < b[0] ? -1 : 1))
    assert(JSON.stringify(got) === JSON.stringify(want), `fates and names ${JSON.stringify(got)}`)
    assert(
      JSON.stringify(f.laid) === JSON.stringify(f.committed),
      `the fates' lay ${JSON.stringify(f.laid)} is not the committed ${JSON.stringify(f.committed)}`,
    )
    assert(anchors.length === 4 && f.committed.length === 4, `${anchors.length} anchors, ${f.committed.length} records`)
    return { fates: got.map(([, x]) => x), anchors: anchors.length }
  },
)
await check(
  "compose: a note the source ties to the author block follows the names option through the reader's own typesetter: off as printed, on its variant with the block's name, never its own row; off and on again the same two drawings (s4-author, ICML's footnote shape; the owner's ruling of 2026-11-13, PDF-READER §18.71)",
  async () => {
    if (!siteHas) return { skipped: siteNone }
    const OFF = { figures: true, tables: true, heads: true, references: false, names: false }
    const { page, context, errors } = await newPage()
    await page.evaluate((u) => window.__h.open(u), indexOf['s4-author'].original)
    await page.evaluate((c) => window.__h.layer('s4-author', { typeset: true, classes: c }), OFF)
    await laidShown(page, 1)
    // (the footnote: the ink unit locate cut of the places its class stores, of the names, with a variant naming the author)
    const ord = await page.evaluate(
      () =>
        window.__h.parts
          .get(1)
          .flows.flat()
          .find((m) => m.kind === 'inknames')?.ord,
    )
    const note = () => page.evaluate((o) => window.__h.drawnOf(1).find((m) => m.ord === o), ord)
    const drawings = [await note()]
    for (const names of [true, false, true]) {
      const from = await page.evaluate(() => window.__h.marks.length)
      await page.evaluate((c) => window.__h.setClasses(c), { ...OFF, names })
      await waitFor(page, (n) => window.__h.marks.slice(n).some((m) => m.what === 'laid' && m.page === 1), from, 10_000)
      await page.waitForTimeout(300)
      drawings.push(await note())
    }
    await context.close()
    assert(!errors.length, errors.join('; '))
    assert(ord !== undefined, 'no note of the names on page 1')
    const [off, on, off2, on2] = drawings
    assert(off?.state === 'left' && off2?.state === 'left', `off: ${JSON.stringify([off, off2])}`)
    assert(JSON.stringify(on2) === JSON.stringify(on), `on again: ${JSON.stringify(on2)}`)
    // (the variant's row with the block's translation of the name, "Zur nnA eeL", set for its element; the note's own row reads
    // "nnA .eeL", the stop inside the reversed word)
    assert(
      on?.state === 'laid' && /:ot Zur nnA eeL\./.test(on.text) && !/\.eeL/.test(on.text),
      `on: ${JSON.stringify(on)}`,
    )
    assert(new Set(drawings.map((d) => JSON.stringify(d))).size === 2, `the drawings: ${JSON.stringify(drawings)}`)
    return { ord, off: off.state, on: on.text }
  },
)
await check(
  'compose: a crop the typesetter cut over two lines (a URL broken) read by the text layer and its copy once, whole, in order (s1-columns)',
  async () => {
    // (the formula "f(x)=x+1" is one item of PDF.js's text, as a URL may be; its crop cut after "f(x)=", the item's middle under
    // the head, the parts given no copy text of their own (2610.21547v1's URLs have none): each part reads the page's characters
    // under it, no space where the line breaks between them)
    const { page, context, errors } = await newPage()
    await page.evaluate((u) => window.__h.open(u), indexOf['s1-columns'].original)
    await page.evaluate(() => window.__h.layer('s1-columns', { cut: { piece: '1', share: 5 / 8, text: ['', ''] } }))
    await laidShown(page, 1)
    await waitFor(page, () => !!window.__h.panes.right.page(1)?.querySelector('.axt-over .textLayer span'))
    const text = await page.evaluate(() => window.__h.textOf(1))
    const spans = await page.evaluate(() =>
      [...window.__h.panes.right.page(1).querySelectorAll('.axt-over .textLayer span')].map((x) => x.textContent),
    )
    await context.close()
    assert(!errors.length, errors.join('; '))
    const count = (s, t) => s.split(t).length - 1
    const around = (s) => {
      const i = s.indexOf('f(x)')
      return i < 0 ? s.slice(0, 120) : s.slice(Math.max(0, i - 30), i + 40)
    }
    assert(
      count(text.text, 'f(x)=') === 1 && count(text.text, 'x+1') === 1 && text.text.includes('f(x)=x+1'),
      `the layer reads ${JSON.stringify(around(text.text))}`,
    )
    const at = spans.indexOf('f(x)=')
    assert(
      at >= 0 && spans[at + 1] === 'x+1',
      `the parts' spans ${JSON.stringify(spans.slice(Math.max(0, at - 1), at + 3))}`,
    )
    const copied = text.copied
    assert(
      count(copied, 'f(x)=') === 1 && count(copied, 'x+1') === 1 && copied.includes('f(x)=x+1'),
      `the copy reads ${JSON.stringify(around(text.copied))}`,
    )
    return { layer: around(text.text), copied: around(text.copied) }
  },
)
await check(
  'compose: a crop carries its own ink and leaves another piece’s in its source behind, in the crops canvas of its page view (s1-columns)',
  async () => {
    // (the typesetter states a crop's own ink and its page's every piece's, typeset's lay/clips.ts, and the reader cuts it by
    // its own and a device pixel round it, clear of the others' (paint.ts cropsOf): 2610.21312v1-zh p5 t58, line 2's glyph
    // tops cut with line 1's formula and left behind as dots; here the formula's crop given the left half of its source as its
    // own ink and the right half as another piece's, and the crops canvas read: ink left of the edge, none right of it)
    const { page, context, errors } = await newPage()
    await page.evaluate((u) => window.__h.open(u), indexOf['s1-columns'].original)
    const r = await page.evaluate(() => window.__h.layer('s1-columns', { clip: { piece: '1', share: 1 / 2 } }))
    const n = r.clipped.page
    await laidShown(page, n)
    await waitFor(page, (n) => !!window.__h.panes.right.page(n)?.querySelector('.axt-over > canvas.axt-crops'), n)
    const ink = await page.evaluate(
      async ({ n, edge, box }) => {
        const c = window.__h.panes.right.page(n).querySelector('.axt-over > canvas.axt-crops')
        const [vx0, vy0, vx1, vy1] = (await window.__h.composed.getPage(n)).view
        const X = (x) => ((x - vx0) * c.width) / (vx1 - vx0),
          Y = (y) => ((vy1 - y) * c.height) / (vy1 - vy0)
        const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data
        let left = 0,
          right = 0
        const cut = X(edge)
        for (let y = Math.floor(Y(box[3])); y < Math.ceil(Y(box[1])); y++)
          for (let x = Math.floor(X(box[0])); x < Math.ceil(X(box[2])); x++) {
            const i = (y * c.width + x) * 4
            if (d[i + 3] < 128 || 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2] > 128) continue
            if (x + 1 <= cut) left++
            else if (x >= cut + 1) right++
          }
        return { left, right, px: [c.width, c.height] }
      },
      { n, edge: r.clipped.edge, box: r.clipped.box },
    )
    await context.close()
    assert(!errors.length, errors.join('; '))
    assert(
      ink.left > 0 && ink.right === 0,
      `the crop's ink: ${ink.left} px left of its own ink's edge, ${ink.right} right of it`,
    )
    return ink
  },
)
await check(
  'compose: a language switch reuses the composed document, the parts and the place; a unit not laid in the new language has its groups back on (s1-columns)',
  async () => {
    const { page, context, errors } = await newPage()
    await page.evaluate((u) => window.__h.open(u), indexOf['s1-columns'].original)
    await page.evaluate(() => window.__h.layer('s1-columns'))
    await laidShown(page, 1)
    await page.evaluate(() => window.__h.panes.goToPage('right', 2))
    await laidShown(page, 2)
    await page.waitForTimeout(300)
    // (page 2's units laid with their groups off; the first one whose text group is off is refused in the new language)
    const was = await page.evaluate(() => window.__h.groupsOf(2))
    const refused = was.find((m) => m.state === 'laid' && m.off & 1 && typeof m.id === 'string')
    assert(refused, `no unit laid with its text off on page 2: ${JSON.stringify(was)}`)
    assert(
      was.every((m) => m.state !== 'laid' || [1, 2, 4].every((bit, i) => !(m.off & bit) || m.on[i] === false)),
      `a laid unit's group on: ${JSON.stringify(was)}`,
    )
    const asked = server.log.length
    const k = await page.evaluate(() => window.__h.marks.length)
    const r = await page.evaluate(
      (id) => window.__h.retarget('fr', 's1-columns', { rowsOf: 'de', refuse: [id] }),
      refused.id,
    )
    // (page 2 laid again in the new language and in place)
    await waitFor(
      page,
      (k) =>
        window.__h.marks.slice(k).some((m) => m.what === 'shown' && m.page === 2 && String(m.key).startsWith('laid:')),
      k,
    )
    await page.waitForTimeout(300)
    const after = await page.evaluate(() => ({ place: window.__h.panes.reading(), probe: window.__h.composer.probe() }))
    const now = await page.evaluate(() => window.__h.groupsOf(2))
    const newAsks = server.log
      .slice(asked)
      .map((l) => l.path)
      .filter((p) => p.startsWith('/api/v2/'))
    await context.close()
    assert(!errors.length, errors.join('; '))
    assert(r.sameComposed, 'the composed document was opened again')
    assert(newAsks.length === 0, `asked again: ${newAsks.join(', ')}`)
    assert(
      r.before.place?.page === after.place?.page && Math.abs(r.before.place.at - after.place.at) < 0.02,
      `the place moved: ${JSON.stringify([r.before.place, after.place])}`,
    )
    // (the refused unit the original's on its page: every group of it on in `laid`; the others laid again, theirs off)
    const gone = now.find((m) => m.ord === refused.ord)
    assert(
      gone && gone.state !== 'laid' && gone.on.every((v) => v !== false),
      `the refused unit: ${JSON.stringify(gone)}`,
    )
    for (const m of now)
      if (m.state === 'laid')
        assert(
          [1, 2, 4].every((bit, i) => !(m.off & bit) || m.on[i] === false),
          `unit ${m.ord} laid with a group on: ${JSON.stringify(m)}`,
        )
    return {
      place: after.place,
      laidPages: after.probe.laidPages,
      objectsAskedAgain: newAsks.length,
      refused: { ord: refused.ord, before: refused.on, after: gone.on },
    }
  },
)
await check(
  "compose: a zoom and a pinch over a laid page keep it laid, its overlay the page's frame (s1-columns)",
  async () => {
    const { page, context, errors } = await newPage()
    await page.evaluate((u) => window.__h.open(u), indexOf['s1-columns'].original)
    await page.evaluate(() => window.__h.layer('s1-columns'))
    await laidShown(page, 1)
    const frame = () =>
      page.evaluate(() => {
        const s = document.querySelector('.axt-pane.right .axt-slot[data-page-number="1"] > .axt-slot-view')
        const v = s.querySelector('.axt-over > svg').getBoundingClientRect(),
          c = s.getBoundingClientRect()
        return {
          key: window.__h.panes.right.showing(1),
          dw: Math.abs(v.width - c.width),
          dh: Math.abs(v.height - c.height),
        }
      })
    const out = []
    for (const z of ['zoomBy(1.25)', 'zoomTo(2)', "zoomTo('page-width')"]) {
      await page.evaluate(`window.__h.panes.${z}`)
      await page.waitForTimeout(800)
      out.push(await frame())
    }
    await page.evaluate(async () => {
      const p = window.__h.panes,
        r = document.querySelector('.axt-pane.right').getBoundingClientRect()
      for (let i = 0; i < 6; i++) {
        p.pinch('right', 1.06, [r.left + 300, r.top + 200])
        await new Promise((f) => requestAnimationFrame(f))
      }
    })
    await page.waitForTimeout(800)
    out.push(await frame())
    await context.close()
    assert(!errors.length, errors.join('; '))
    for (const f of out)
      assert(String(f.key).startsWith('laid:') && f.dw < 1.5 && f.dh < 1.5, `after a zoom: ${JSON.stringify(f)}`)
    return { steps: out.length }
  },
)

await check(
  'compose: the highlight from lit on both panes, the same unit, what is painted is what is hit (s1-columns)',
  async () => {
    const { page, context, errors } = await newPage()
    await page.evaluate((u) => window.__h.open(u), indexOf['s1-columns'].original)
    await page.evaluate(() => window.__h.layer('s1-columns'))
    await laidShown(page, 1)
    const ords = await page.evaluate(() =>
      window.__h.composer
        .laid(1)
        .members.filter((m) => m.state === 'laid')
        .map((m) => m.ord),
    )
    const out = []
    for (const ord of ords.slice(0, 4)) {
      for (const side of ['right', 'left']) {
        const pt = await page.evaluate(([o, s]) => window.__h.pointOf(1, o, s), [ord, side])
        if (!pt) continue
        await page.mouse.move(pt.x, pt.y)
        await page.waitForTimeout(80)
        const r = await page.evaluate(() => ({ lit: window.__h.highlight.lit, bands: window.__h.highlight.bands() }))
        out.push({
          ord,
          side,
          lit: r.lit?.id ?? null,
          bands: r.bands,
          // (its sentences' shapes; its displays, blocks of their own, never with it)
          want: { left: pt.left, right: pt.right },
        })
      }
    }
    await page.mouse.move(5, 5)
    await page.waitForTimeout(300)
    const after = await page.evaluate(() => ({ lit: window.__h.highlight.lit, bands: window.__h.highlight.bands() }))
    await context.close()
    assert(!errors.length, errors.join('; '))
    for (const x of out)
      assert(
        x.lit === x.ord && x.bands.left === x.want.left && x.bands.right === x.want.right,
        `hovering ${x.side} over ${x.ord}: ${JSON.stringify(x)}`,
      )
    assert(
      after.lit === null && after.bands.left === 0 && after.bands.right === 0,
      `a miss kept ${JSON.stringify(after)}`,
    )
    return { hovers: out.length }
  },
)

await check(
  'compose: a sentence across a display lit as a bar on each of its rows, the display never with it, on both panes; the display alone where hovered (s1-columns, a member’s lit restated)',
  async () => {
    const { page, context, errors } = await newPage()
    await page.evaluate((u) => window.__h.open(u), indexOf['s1-columns'].original)
    await page.evaluate(() => window.__h.layer('s1-columns'))
    await laidShown(page, 1)
    // (a laid member's first four lines on A in one column, restated as the typesetter states a sentence going on past a display
    // (the owner's report of 2026-11-09, 2602.23285v2 p15): its first line one sentence, its second and fourth the next, its
    // third a display of its own (piece 901) between them; the same boxes on both panes)
    const got = await page.evaluate(() => {
      for (const m of window.__h.composer.laid(1).members) {
        if (m.state !== 'laid' || m.lit.dir || m.lit.left.length !== 1) continue
        const rows = [...m.lit.left[0]].sort((a, b) => b[3] - a[3]).slice(0, 4)
        if (
          rows.length < 4 ||
          rows.some((b, i) => i && Math.min(b[2], rows[i - 1][2]) - Math.max(b[0], rows[i - 1][0]) < 20)
        )
          continue
        const per = [[rows[0]], [rows[1], rows[3]]]
        m.lit = { left: per, right: per, own: [['901', [rows[2]]]] }
        return { ord: m.ord, row: rows[1], display: rows[2] }
      }
      return null
    })
    assert(got, 'no laid member of four lines in one column on page 1')
    const pointAt = (side, b) =>
      page.evaluate(
        ([s, b]) => {
          const el = window.__h.panes.pageElement(s, 1),
            q = window.__h.panes.boxOf(s, 1, b),
            r = el.getBoundingClientRect()
          return { x: r.left + el.clientLeft + q.left + q.width / 2, y: r.top + el.clientTop + q.top + q.height / 2 }
        },
        [side, b],
      )
    /** each pane's outlines painted and whether one of them holds the display's middle (the path's own fill) */
    const painted = () =>
      page.evaluate((d) => {
        const out = {}
        for (const side of ['left', 'right']) {
          const layer = window.__h.panes.pageElement(side, 1).querySelector(':scope > .axt-hl-layer')
          const q = window.__h.panes.boxOf(side, 1, d),
            mx = q.left + q.width / 2,
            my = q.top + q.height / 2
          let outlines = 0,
            filled = false
          for (const el of layer?.children ?? []) {
            const [L, T, W, H] = ['left', 'top', 'width', 'height'].map((k) => parseFloat(el.style[k]))
            const path = el.querySelector('path')
            if (path) {
              outlines += (path.getAttribute('d').match(/M/g) ?? []).length
              if (path.isPointInFill(new DOMPoint(mx - L, my - T))) filled = true
            } else {
              outlines++
              if (mx >= L && mx <= L + W && my >= T && my <= T + H) filled = true
            }
          }
          out[side] = { outlines, filled }
        }
        return out
      }, got.display)
    const steps = {}
    for (const side of ['right', 'left']) {
      const pt = await pointAt(side, got.row)
      await page.mouse.move(pt.x, pt.y)
      await page.waitForTimeout(80)
      steps[`sentence from ${side}`] = {
        lit: await page.evaluate(() => window.__h.highlight.lit),
        ...(await painted()),
      }
    }
    const pd = await pointAt('left', got.display)
    await page.mouse.move(pd.x, pd.y)
    await page.waitForTimeout(80)
    steps.display = {
      lit: await page.evaluate(() => window.__h.highlight.lit),
      bands: await page.evaluate(() => window.__h.highlight.bands()),
      ...(await painted()),
    }
    await page.mouse.move(3, 3)
    await page.waitForTimeout(300)
    await page.evaluate((o) => window.__h.highlight.light({ id: o, s: -1 }), got.ord)
    steps.whole = { bands: await page.evaluate(() => window.__h.highlight.bands()), ...(await painted()) }
    await context.close()
    assert(!errors.length, errors.join('; '))
    for (const side of ['right', 'left']) {
      const x = steps[`sentence from ${side}`]
      assert(
        x.lit?.id === got.ord && x.lit.s === 1 && ['left', 'right'].every((p) => x[p].outlines === 2 && !x[p].filled),
        `the sentence hovered from the ${side}: ${JSON.stringify(x)}`,
      )
    }
    const d = steps.display
    assert(
      d.lit?.id === got.ord &&
        d.lit.s === -2 - 901 &&
        d.bands.left === 1 &&
        d.bands.right === 1 &&
        d.left.filled &&
        d.right.filled,
      `the display hovered: ${JSON.stringify(d)}`,
    )
    const w = steps.whole
    assert(
      w.bands.left === 2 && w.bands.right === 2 && ['left', 'right'].every((p) => w[p].outlines === 3 && !w[p].filled),
      `the member lit whole: ${JSON.stringify(w)}`,
    )
    return { ord: got.ord }
  },
)

await check(
  "compose: a turned page's highlight and links turned with it on both panes, its lines lit end to end, what is painted is what is hit (s3-turned)",
  async () => {
    const { page, context, errors } = await newPage()
    await page.evaluate((u) => window.__h.open(u), indexOf['s3-turned'].original)
    await page.evaluate(() => window.__h.layer('s3-turned'))
    await laidShown(page, 1)
    // (page 1, turned a quarter: its laid member of the most lines)
    const ord = await page.evaluate(() => {
      const ms = window.__h.composer.laid(1).members.filter((m) => m.state === 'laid')
      ms.sort((a, b) => b.lit.right.flat().length - a.lit.right.flat().length)
      for (const s of ['left', 'right']) window.__h.panes.pageElement(s, 1).id = `axt-shot-${s}`
      return ms[0].ord
    })
    const shoot = async () => ({
      left: (await page.locator('#axt-shot-left').screenshot({ animations: 'disabled' })).toString('base64'),
      right: (await page.locator('#axt-shot-right').screenshot({ animations: 'disabled' })).toString('base64'),
    })
    const unlit = await shoot()
    const pt = await page.evaluate((o) => window.__h.pointOf(1, o, 'right'), ord)
    await page.mouse.move(pt.x, pt.y)
    await page.waitForTimeout(150)
    const lit = await page.evaluate(() => window.__h.highlight.lit)
    const shot = await shoot()
    const sides = {}
    for (const side of ['left', 'right']) {
      const points = await page.evaluate(([o, s]) => window.__h.linePoints(1, o, s), [ord, side])
      const differ = await page.evaluate(
        ([a, b, at]) => window.__h.differAt(a, b, at),
        [unlit[side], shot[side], points.map((p) => p.at)],
      )
      // (each point hovered lights the same member: the point turned back into the page's frame finds its row)
      const hits = []
      for (const p of points) {
        await page.mouse.move(p.x, p.y)
        await page.waitForTimeout(40)
        hits.push(await page.evaluate(() => window.__h.highlight.lit?.id ?? null))
      }
      sides[side] = { points: points.length, unlitAt: differ.filter((d) => d === 0).length, hits }
    }
    // (its link turned with it: the anchor where the page's link box shows, a click on it out through the host)
    const links = await page.evaluate(() => window.__h.linksOf(1))
    const boxes = await page.evaluate(() => window.__h.linkBoxesOf(1))
    const a = links.find((l) => l.href?.startsWith('https:'))
    if (a) await page.mouse.click(a.rect.x + a.rect.width / 2, a.rect.y + a.rect.height / 2)
    const external = await page.evaluate(() => window.__h.external)
    await context.close()
    assert(!errors.length, errors.join('; '))
    assert(
      a && boxes.length === 1 && ['x', 'y', 'width', 'height'].every((k) => Math.abs(a.rect[k] - boxes[0][k]) <= 1),
      `the turned page's link ${JSON.stringify(a?.rect)} against its box ${JSON.stringify(boxes)}`,
    )
    assert(external.includes('https://example.invalid/turned'), `a click on it opened ${JSON.stringify(external)}`)
    assert(lit?.id === ord, `hovering ${ord} lit ${JSON.stringify(lit)}`)
    for (const [side, s] of Object.entries(sides)) {
      assert(s.points >= 6 && s.unlitAt === 0, `${side}: ${s.unlitAt} of ${s.points} points along the lines not lit`)
      assert(
        s.hits.every((h) => h === ord),
        `${side}: the points along the lines light ${JSON.stringify(s.hits)}, not ${ord}`,
      )
    }
    return { ord, points: { left: sides.left.points, right: sides.right.points } }
  },
)

// ---------------------------------------------------------------- deliverables 5 and 6: openReader with a fake host
const probe = (page) => page.evaluate((i) => window.__h.readers[i ?? 0].reader.probe(), 0)
const readerLaid = (page, i = 0) =>
  waitFor(
    page,
    (i) => {
      const p = window.__h.readers[i].reader.probe()
      return p.laidPages > 0 && p['at.rightDrawn'] !== undefined
    },
    i,
    25_000,
  ).catch(async (e) => {
    throw new Error(
      `${e.message.split('\n')[0]}: ${JSON.stringify(await page.evaluate((i) => ({ probe: window.__h.readers[i].reader.probe(), state: window.__h.readers[i].reader.state(), asked: window.__h.readers[i].asked.map((a) => a.url).slice(0, 12) }), i))}`,
    )
  })
await check(
  "reader: the original at once, the layer's code after the left's page 1, the pages laid (website host)",
  async () => {
    const { page, context, errors } = await newPage()
    const r = await page.evaluate(() => window.__h.reader('s1-columns', { host: 'web' }))
    await readerLaid(page)
    const p = await probe(page)
    const st = await page.evaluate(() => window.__h.readers[0].reader.state())
    await context.close()
    assert(!errors.length, errors.join('; '))
    assert(
      r.askedBeforeReturn.some((u) => u.startsWith(indexOf['s1-columns'].original)),
      `asked before openReader returned: ${JSON.stringify(r.askedBeforeReturn)}`,
    )
    assert(
      p['at.code'] >= p['at.leftDrawn'],
      `the layer's code (${p['at.code']} ms) before the left's page 1 (${p['at.leftDrawn']} ms)`,
    )
    assert(
      st.layer.s === 'ready' && st.original.s === 'open' && st.rows.s === 'complete',
      `state ${JSON.stringify([st.original, st.layer, st.rows])}`,
    )
    return { moments: Object.fromEntries(Object.entries(p).filter(([k]) => k.startsWith('at.'))), rows: st.rows }
  },
)
// ---------------------------------------------------------------- the first sight (docs/PDF-READER.md §11.5, "The open's
// order"): the session's gate opens on the first page drawn in a pane shown, whichever pane, or at its bound where none is drawn
// by then; a page in view shows the original's own view as soon as it can be drawn, page 1 as page 2. Read by the order of
// events alone: the reader's own moments, and what the right's slots hold as a reader sees them
/** the right pane's slots watched from before the open, on the page's clock: when each page's slot first holds a drawing (a
 *  canvas: a page view put in place once drawn, or the left's copy once taken; the skeleton holds none), and when a laid page
 *  first stands there (its overlay: the translation shown) */
const watchSlots = (page) =>
  page.evaluate(() => {
    const seen = { drawn: {}, laid: {} }
    const look = () => {
      const t = performance.now()
      for (const slot of document.querySelectorAll('.pane[data-side="right"] .axt-slot')) {
        const n = slot.dataset.pageNumber
        if (!(n in seen.drawn) && slot.querySelector(':scope > .axt-slot-view canvas')) seen.drawn[n] = t
        if (!(n in seen.laid) && slot.querySelector(':scope > .axt-slot-view .axt-over')) seen.laid[n] = t
      }
    }
    new MutationObserver(look).observe(document.body, { childList: true, subtree: true })
    window.__slots = seen
  })
/** the open's readings (AXT_OPENS_OUT), by window, CPU rate and link */
const opens = {}
/** the layer's code chunk (the composer's module, which the code's ask imports first) */
const CODE_CHUNK = /\/assets\/composer-[^/]+\.js$/
/**
 * s1-columns opened under the chrome in a window of `viewport` (the display `o.display`, else the defaults') at `rate`x CPU,
 * its right slots watched: ms from openReader, each pane's page 1 first drawn (the panes' own word: `leftDrawn`,
 * `rightDrawn`), the right's pages 1 and 2 as their slots show them, page 1's translation, the code asked and in, and the gate's
 * bound where it came. `held`: the layer's code held from the browser until the right's page 1 is drawn, read then (what a
 * page in view shows owes nothing to the code); else read once page 1's translation stands (the open's moments, a reading)
 */
async function openRead(key, viewport, rate, o = {}, held = false) {
  const { page, context, errors } = await newPage({ viewport, path: 'chrome.html' })
  try {
    const cdp = browserName === 'chromium' ? await context.newCDPSession(page) : null
    if (cdp) await cdp.send('Emulation.setCPUThrottlingRate', { rate })
    // (the chunk's ask met and held, never answered: `caught` once it is)
    let hit = () => {}
    const caught = new Promise((f) => {
      hit = () => f(true)
    })
    if (held) await context.route(CODE_CHUNK, () => hit())
    await watchSlots(page)
    await page.evaluate(([n, x]) => window.__c.open(n, x), ['s1-columns', o])
    await waitFor(
      page,
      (h) => (h ? window.__slots?.drawn[1] : window.__slots?.laid[1]) !== undefined,
      held,
      LINK ? 90_000 : 25_000,
    ).catch(async () => {
      const seen = await page.evaluate(() => ({ p: window.__c.reader?.probe(), slots: window.__slots }))
      throw new Error(
        `${held ? "page 1 never drawn while the layer's code was held" : "page 1's translation never shown"}: ${JSON.stringify(seen)}`,
      )
    })
    const r = await page.evaluate(() => ({
      p: window.__c.reader.probe(),
      slots: window.__slots,
      narrow: document.body.hasAttribute('data-axt-narrow'),
      display: document.body.getAttribute('data-axt-pdf-mode'),
    }))
    if (cdp) await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 })
    assert(!errors.length, errors.join('; '))
    const t0 = r.p['at.open']
    const ms = (t) => (t === undefined ? null : Math.round(t - t0))
    const at = (k) => r.p[`at.${k}`] ?? null
    const out = {
      narrow: r.narrow,
      display: r.display,
      originalOpen: at('originalOpen'),
      leftP1: at('leftDrawn'),
      rightP1: at('rightDrawn'),
      slotP1: ms(r.slots.drawn[1]),
      slotP2: ms(r.slots.drawn[2]),
      translationP1: ms(r.slots.laid[1]),
      codeAsked: at('codeAsked'),
      codeIn: at('code'),
      gateBound: at('gateBound'),
    }
    if (!held) opens[`${key}@${rate}x${LINK ? `@${LINK.latency},${LINK.bytesPerS / 1024}` : ''}`] = out
    else {
      // (the hold itself: the chunk's ask met by the route and the code never in, else the chunk's name moved and the rows
      // read an open with nothing held)
      const met = await Promise.race([caught, new Promise((f) => setTimeout(() => f(false), LINK ? 60_000 : 10_000))])
      assert(met && out.codeIn === null, `the layer's code not held (CODE_CHUNK met: ${met}): ${JSON.stringify(out)}`)
    }
    return out
  } finally {
    await context.close()
  }
}
/** the gate's rule over one open's readings, the first page drawn in a shown pane at `sight`: the code asked after it where the
 *  gate's bound did not come; where it came, no page of the right stood drawn before it */
function gateHeld(r, sight) {
  if (r.gateBound === null) {
    assert(
      r.codeAsked !== null && sight !== null && r.codeAsked >= sight,
      `the code asked before the first sight: ${JSON.stringify(r)}`,
    )
    return
  }
  const drawn = [r.slotP1, r.slotP2].filter((t) => t !== null)
  assert(
    drawn.every((t) => t >= r.gateBound) && (sight === null || sight >= r.gateBound),
    `the gate's bound came with a page drawn before it: ${JSON.stringify(r)}`,
  )
}
const PHONE_OPEN = { width: 393, height: 760 }
const WIDE_OPEN = { width: 1400, height: 900 }
/** the windows: a phone's (the narrow rule: the translation alone), a wide one showing the translation alone, side by side,
 *  and side by side with the sync off (the right's pages its own page views: no copy of the left's) */
const OPENS = [
  ['phone', PHONE_OPEN, {}, "at a phone's width the translation alone"],
  ['wide-translation', WIDE_OPEN, { display: 'translation' }, 'a wide window showing the translation alone'],
  ['wide', WIDE_OPEN, {}, 'side by side'],
  ['wide-unsynced', WIDE_OPEN, { sync: false }, 'side by side with the sync off'],
]
for (const rate of [1, 4]) {
  for (const [key, viewport, o, what] of OPENS) {
    const alone = key === 'phone' || key === 'wide-translation'
    await check(
      alone
        ? `first sight: ${what}, the layer's code held: page 1 drawn (the original's own view) no later than page 2, the first page drawn in the pane opens the session's gate (the code asked after it, its bound only where none is drawn), the left out of the display draws nothing (s1-columns, ${rate}x CPU)`
        : key === 'wide'
          ? `first sight: ${what} as before, the layer's code held: the left's page 1 first, the right's page 1 its copy after it, the gate opened by it (the code asked after it) (s1-columns, ${rate}x CPU)`
          : `first sight: ${what}, the layer's code held: the right's page 1 drawn by its own view, the first page drawn in either pane opens the gate (the code asked after it, its bound only where none is drawn) (s1-columns, ${rate}x CPU)`,
      async () => {
        const r = await openRead(key, viewport, rate, o, true)
        assert(
          r.narrow === (key === 'phone') && r.display === (o.display ?? 'bilingual'),
          `another window than asked: ${JSON.stringify(r)}`,
        )
        if (alone) {
          assert(r.leftP1 === null, `the left drew while out of the display: ${JSON.stringify(r)}`)
          assert(r.slotP2 === null || r.slotP1 <= r.slotP2, `page 1 drawn after page 2: ${JSON.stringify(r)}`)
          gateHeld(r, r.rightP1)
        } else if (key === 'wide') {
          assert(
            r.leftP1 !== null && r.rightP1 !== null && r.rightP1 >= r.leftP1,
            `the left's page 1 not first: ${JSON.stringify(r)}`,
          )
          gateHeld(r, r.leftP1)
        } else {
          assert(r.leftP1 !== null && r.rightP1 !== null, `a pane's page 1 not drawn: ${JSON.stringify(r)}`)
          gateHeld(r, Math.min(r.leftP1, r.rightP1))
        }
        return r
      },
    )
    await check(`first sight: the open's moments, ${what} (s1-columns, ${rate}x CPU; a reading)`, () =>
      openRead(key, viewport, rate, o),
    )
  }
}
if (process.env.AXT_OPENS_OUT) writeFileSync(process.env.AXT_OPENS_OUT, `${JSON.stringify(opens, null, 1)}\n`)
// ---------------------------------------------------------------- the original from origins that hide Content-Range and ETag
// (docs/PDF-READER.md §11.5: a host's origins, read by the proven source, every chunk proven against the head before the
// composed document takes it), on the proven source's paper: its hidden origin first, our server's copy second
const longOrigins = () => [
  { name: 'hidden', url: `${hidden.origin}/h/${LONG.paper}` },
  { name: 'ours', url: `/api/v2/o/arxiv/${LONG.seg}.pdf` },
]
/** each origin's asks of the original since `from` (the logs' lengths then), its preflights aside */
const longMark = () => ({ hidden: hidden.log.length, ours: server.log.length })
const longAsks = (from) => ({
  hidden: hidden.log.slice(from.hidden).filter((x) => x.method === 'GET' && x.path === `/h/${LONG.paper}`),
  ours: server.log.slice(from.ours).filter((x) => x.path === `/api/v2/o/arxiv/${LONG.seg}.pdf`),
})
const longTail = `bytes=${5 * 65536}-${LONG.original.length - 1}`
/** a reader of the proven source's paper over the two origins, the host's verdict on a chunk that proved on none `verdict` */
const longReader = (page, verdict = 'same') =>
  page.evaluate(
    ([paper, origins, verdict]) => window.__h.reader('s1-columns', { host: 'web', paper, origins, verdict }),
    [LONG.paper, longOrigins(), verdict],
  )
await check(
  'proven: the original from an origin that hides Content-Range and ETag: both panes, every chunk proven, two requests',
  async () => {
    Object.assign(longModes, { hidden: 'right', ours: 'right' })
    const { page, context, errors } = await newPage()
    try {
      // (what the page's own script reads of the hidden origin's answer: neither header, as of arXiv's)
      const seen = await page.evaluate(async (u) => {
        const r = await fetch(u, { headers: { range: 'bytes=0-65535' }, cache: 'no-store' })
        const out = {
          status: r.status,
          range: r.headers.get('content-range'),
          etag: r.headers.get('etag'),
          length: r.headers.get('content-length'),
        }
        await r.body?.cancel()
        return out
      }, longOrigins()[0].url)
      assert(
        seen.status === 206 && seen.range === null && seen.etag === null && seen.length === '65536',
        `the hidden origin's answer as the page reads it: ${JSON.stringify(seen)}`,
      )
      const from = longMark()
      await longReader(page)
      await readerLaid(page)
      const p = await probe(page)
      const st = await page.evaluate(() => window.__h.readers[0].reader.state())
      const asks = longAsks(from)
      assert(!errors.length, errors.join('; '))
      assert(
        st.layer.s === 'ready' && st.original.s === 'open' && st.rows.s === 'complete',
        `state ${JSON.stringify([st.original, st.layer, st.rows])}`,
      )
      assert(
        JSON.stringify(asks.hidden.map((x) => x.range).sort()) === JSON.stringify([longTail, null].sort()),
        `the hidden origin asked ${JSON.stringify(asks.hidden.map((x) => x.range))}`,
      )
      assert(asks.ours.length === 0, `our server's copy asked ${asks.ours.length} times`)
      assert(
        p['original.hidden.proven'] === LONG.chunks && p['original.hidden.left'] === null && p['at.composedOpen'] > 0,
        `the probe ${JSON.stringify(Object.fromEntries(Object.entries(p).filter(([k]) => k.startsWith('original') || k.startsWith('at.'))))}`,
      )
      return { asks: asks.hidden.length, proven: p['original.hidden.proven'], laid: p.laidPages }
    } finally {
      await context.close()
    }
  },
)
await check(
  'proven: the first origin failing mid-read moves to the second, no unproven byte drawn: one run of the chunks not held',
  async () => {
    Object.assign(longModes, { hidden: 'cut', ours: 'right' })
    const { page, context, errors } = await newPage()
    // (the browser's own report of the connection this check cuts, at the hidden origin: the fault the check makes)
    const cut = []
    page.on('console', (m) => {
      if (m.type() === 'error' && (m.location()?.url ?? '').startsWith(hidden.origin)) cut.push(m.text())
    })
    try {
      const from = longMark()
      await longReader(page)
      await readerLaid(page)
      const p = await probe(page)
      const st = await page.evaluate(() => window.__h.readers[0].reader.state())
      const asks = longAsks(from)
      const others = errors.filter((e) => !cut.includes(e))
      assert(!others.length, others.join('; '))
      assert(
        st.layer.s === 'ready' && st.original.s === 'open' && st.rows.s === 'complete',
        `state ${JSON.stringify([st.original, st.layer, st.rows])}`,
      )
      assert(
        asks.ours.length === 1 && asks.ours[0].range?.startsWith(`bytes=${3 * 65536}-`),
        `our server's copy asked ${JSON.stringify(asks.ours.map((x) => x.range))}`,
      )
      assert(
        ['network', 'length'].includes(p['original.hidden.left']) &&
          p['original.hidden.proven'] + p['original.ours.proven'] === LONG.chunks,
        `the probe ${JSON.stringify(Object.fromEntries(Object.entries(p).filter(([k]) => k.startsWith('original'))))}`,
      )
      return { left: p['original.hidden.left'], ours: asks.ours[0].range, laid: p.laidPages }
    } finally {
      longModes.hidden = 'right'
      await context.close()
    }
  },
)
await check(
  'proven: changed bytes on both origins: no page laid over them, the layer refused, the host told once',
  async () => {
    Object.assign(longModes, { hidden: 'changed', ours: 'changed' })
    const { page, context } = await newPage()
    try {
      await page.evaluate(() => {
        window.__h.unproven.length = 0
      })
      await longReader(page)
      await waitFor(page, () => window.__h.readers[0].reader.state().layer.s === 'refused', undefined, 25_000)
      const p = await probe(page)
      const st = await page.evaluate(() => window.__h.readers[0].reader.state())
      const told = await page.evaluate(() => window.__h.unproven)
      assert(st.layer.why === 'mismatch', `the layer ${JSON.stringify(st.layer)}`)
      assert(p.laidPages === 0 && p['at.composedOpen'] === undefined, `pages laid ${p.laidPages}`)
      assert(
        told.length === 1 && told[0].catalog === LONG.head && told[0].chunk === 3,
        `the host told ${JSON.stringify(told)}`,
      )
      return { told: told[0], layer: st.layer.why }
    } finally {
      Object.assign(longModes, { hidden: 'right', ours: 'right' })
      await context.close()
    }
  },
)
await check(
  "proven: no origin proves the original, a range that fails while PDF.js opens the re-open: the original's pane shows the file as served (open, not ours, nothing laid over it), never opening for ever, nothing asked again once it is open",
  async () => {
    // (the file's last chunk not the head's on both origins: the re-open after the mismatch reads it under the head's facts, and
    // PDF.js, which reads a file's end before it opens, waits for ever for the range of it the source refuses; the original is
    // then read again from every origin with no facts: the lead's ruling of 2026-11-30, PDF-READER §11.5)
    Object.assign(longModes, { hidden: 'trailer', ours: 'trailer' })
    const { page, context } = await newPage()
    try {
      await page.evaluate(() => {
        window.__h.unproven.length = 0
      })
      await longReader(page)
      await waitFor(page, () => window.__h.readers[0].reader.state().layer.s === 'refused', undefined, 25_000)
      // (the left's first page drawn from the file as served)
      await waitFor(
        page,
        () => {
          const v = document.querySelector('.axt-pane.left .pdfViewer > .page[data-page-number="1"]')
          return !!v?.hasAttribute('data-loaded') && !!v.querySelector('.canvasWrapper > canvas')
        },
        undefined,
        15_000,
      )
      const from = longMark()
      await page.waitForTimeout(3000)
      const st = await page.evaluate(() => window.__h.readers[0].reader.state())
      const told = await page.evaluate(() => window.__h.unproven)
      const p = await probe(page)
      const asks = longAsks(from)
      assert(st.layer.why === 'mismatch', `the layer ${JSON.stringify(st.layer)}`)
      assert(
        told.length === 1 && told[0].catalog === LONG.head && told[0].chunk === LONG.chunks - 1,
        `the host told ${JSON.stringify(told)}`,
      )
      assert(
        st.original.s === 'open' && !st.original.ours && p.laidPages === 0,
        `the original 3 s after its first page was drawn: ${JSON.stringify(st.original)}, pages laid ${p.laidPages}`,
      )
      assert(
        asks.hidden.length + asks.ours.length === 0,
        `asked again since: ${JSON.stringify({ hidden: asks.hidden.map((x) => x.range), ours: asks.ours.map((x) => x.range) })}`,
      )
      return { original: st.original, told: told[0] }
    } finally {
      Object.assign(longModes, { hidden: 'right', ours: 'right' })
      await context.close()
    }
  },
)
await check(
  "proven: after a mismatch, the file remade: the original read again from every origin as served, the host's verdict 'changed' follows the document again, and the layer made again over the file is laid",
  async () => {
    Object.assign(longModes, { hidden: 'trailer', ours: 'trailer' })
    // (our server prepares the paper again over the file remade once its copy is asked: the document followed after the
    // verdict names that layer)
    modes[LONG.seg] = { kind: 'remade' }
    const { page, context } = await newPage()
    try {
      await longReader(page, 'changed')
      await readerLaid(page)
      const st = await page.evaluate(() => window.__h.readers[0].reader.state())
      const told = await page.evaluate(() => window.__h.unproven)
      const p = await probe(page)
      assert(told.length === 1 && told[0].catalog === LONG.head, `the host told ${JSON.stringify(told)}`)
      assert(
        st.layer.s === 'ready' && st.original.s === 'open' && !st.original.ours,
        `state ${JSON.stringify([st.original, st.layer])}`,
      )
      assert(p['at.composedOpen'] > 0 && p.laidPages > 0, `pages laid ${p.laidPages}`)
      return { told: told[0], laid: p.laidPages }
    } finally {
      delete modes[LONG.seg]
      Object.assign(longModes, { hidden: 'right', ours: 'right' })
      await context.close()
    }
  },
)
// ---------------------------------------------------------------- our copy of the original by the digest the head states
// (docs/PDF-READER.md §11.5, "Our copy once a head is read"): a host that forms our copy's address for the bytes of a digest
// (Host.copy) is asked it for every source of the original opened after a head; one written before it reads our copy as before
/** a reader of the proven source's paper over the website's host (our copy of its original, by ranges), naming our copy by
 *  digest (`copy`) or not */
const copyReader = (page, copy) =>
  page.evaluate(([paper, copy]) => window.__h.reader('s1-columns', { host: 'web', paper, copy }), [LONG.paper, copy])
/** the asks of our server's copies of the proven source's paper since `from` (the log's length then): at the address that names
 *  the paper alone, at an address that names a digest; all of them and the bytes they asked */
const copyAsks = (from) => {
  const asks = server.log.slice(from).filter((x) => x.path.startsWith(`/api/v2/o/arxiv/${LONG.seg}`))
  const bytesOf = (x) => {
    const m = /^bytes=(\d+)-(\d+)$/.exec(x.range ?? '')
    return m ? Number(m[2]) - Number(m[1]) + 1 : 0
  }
  return {
    first: asks.filter((x) => x.path === `/api/v2/o/arxiv/${LONG.seg}.pdf`),
    byDigest: asks.filter((x) => x.path.startsWith(`/api/v2/o/arxiv/${LONG.seg}/`)),
    requests: asks.length,
    bytes: asks.reduce((n, x) => n + bytesOf(x), 0),
  }
}
/** the head's original's digest: the address our copy of it is asked at once the head is read */
const longCopy = `/api/v2/o/arxiv/${LONG.seg}/${createHash('sha256').update(LONG.original).digest('hex')}.pdf`
await check(
  "copy by digest: our first copy other bytes than the head's original (a file arXiv remade after it was stored): the re-open after the mismatch asks the copy at the head's digest, proven, the layer laid",
  async () => {
    Object.assign(longModes, { hidden: 'right', ours: 'trailer' })
    const { page, context } = await newPage()
    try {
      const from = server.log.length
      await copyReader(page, true)
      await readerLaid(page)
      const st = await page.evaluate(() => window.__h.readers[0].reader.state())
      const p = await probe(page)
      const asks = copyAsks(from)
      assert(
        st.layer.s === 'ready' && st.original.s === 'open' && st.original.ours,
        `state ${JSON.stringify([st.original, st.layer])}`,
      )
      assert(
        asks.byDigest.length > 0 && asks.byDigest.every((x) => x.path === longCopy),
        `asked by digest ${JSON.stringify(asks.byDigest.map((x) => x.path))}`,
      )
      assert(p['at.composedOpen'] > 0 && p.laidPages > 0, `pages laid ${p.laidPages}`)
      return { first: asks.first.length, byDigest: asks.byDigest.length, laid: p.laidPages }
    } finally {
      Object.assign(longModes, { hidden: 'right', ours: 'right' })
      await context.close()
    }
  },
)
await check(
  'copy by digest: a host that names no copy (one written before it): our first copy other bytes, the re-open asks the copy that names the paper alone, as before: the layer refused, nothing asked by digest',
  async () => {
    Object.assign(longModes, { hidden: 'right', ours: 'trailer' })
    const { page, context } = await newPage()
    try {
      const from = server.log.length
      await copyReader(page, false)
      await waitFor(page, () => window.__h.readers[0].reader.state().layer.s === 'refused', undefined, 25_000)
      const st = await page.evaluate(() => window.__h.readers[0].reader.state())
      const asks = copyAsks(from)
      assert(st.layer.why === 'mismatch', `the layer ${JSON.stringify(st.layer)}`)
      assert(
        asks.byDigest.length === 0 && asks.first.length > 0,
        `asked ${JSON.stringify({ first: asks.first.length, byDigest: asks.byDigest.map((x) => x.path) })}`,
      )
      return { first: asks.first.length, layer: st.layer.why, original: st.original.s }
    } finally {
      Object.assign(longModes, { hidden: 'right', ours: 'right' })
      await context.close()
    }
  },
)
await check(
  "copy by digest: an unchanged paper (our first copy the head's original): the same requests and bytes with a host that names a copy as with one that does not, none by digest",
  async () => {
    Object.assign(longModes, { hidden: 'right', ours: 'right' })
    const seen = {}
    for (const copy of [false, true]) {
      const { page, context } = await newPage()
      try {
        const from = server.log.length
        await copyReader(page, copy)
        await readerLaid(page)
        // (what the pages near the view read, in after the first laid page's)
        await page.waitForTimeout(1500)
        const asks = copyAsks(from)
        seen[copy ? 'copy' : 'none'] = { requests: asks.requests, bytes: asks.bytes, byDigest: asks.byDigest.length }
      } finally {
        await context.close()
      }
    }
    assert(seen.copy.byDigest === 0 && seen.none.byDigest === 0, `asked by digest ${JSON.stringify(seen)}`)
    assert(
      seen.copy.requests === seen.none.requests && seen.copy.bytes === seen.none.bytes,
      `not the same: ${JSON.stringify(seen)}`,
    )
    return seen
  },
)
/** LATE's origins: its hidden origin first, our server's copy second */
const lateOrigins = () => [
  { name: 'hidden', url: `${hidden.origin}/h/${LATE.paper}` },
  { name: 'ours', url: `/api/v2/o/arxiv/${LATE.seg}.pdf` },
]
/** waitFor on the first reader, its state, probe and the host's report in the failure's message */
const waitReader = (page, fn, what, ms = 25_000) =>
  waitFor(page, fn, undefined, ms).catch(async (e) => {
    const r = await page.evaluate(() => ({
      state: window.__h.readers[0].reader.state(),
      probe: Object.fromEntries(
        Object.entries(window.__h.readers[0].reader.probe()).filter(
          ([k]) => k.startsWith('original') || k.startsWith('at.') || ['layer', 'laidPages'].includes(k),
        ),
      ),
      unproven: window.__h.unproven,
    }))
    throw new Error(
      `${what}: ${e.message.split('\n')[0]}: ${JSON.stringify([r.state.original, r.state.layer, r.probe, r.unproven])}`,
    )
  })
/** whether the left's page n is drawn (PDF.js's data-loaded and a canvas in its wrapper) */
const leftDrawn = (page, n) =>
  page.evaluate((n) => {
    const v = document.querySelector(`.axt-pane.left .pdfViewer > .page[data-page-number="${n}"]`)
    return !!v?.hasAttribute('data-loaded') && !!v.querySelector('.canvasWrapper > canvas')
  }, n)
await check(
  "proven: after a mismatch, the re-open's own once its document is open: no page waits for ever on a source refused for good, the original's pane shows the file as served, its page 2 drawn; the reader's retry opens our copy on both panes, the layer's head read again and laid",
  async () => {
    // (chunk 3 not the head's on both origins: the first open's proof refuses it, and the re-open on our server's copy opens
    // from chunk 0 and the tail while its stream stands after chunk 2; chunk 3 then comes, and is refused, before page 2,
    // whose content it holds, is drawn)
    const release = Promise.withResolvers()
    Object.assign(lateModes, { hidden: 'changed', ours: 'changed', hold: release.promise })
    const { page, context } = await newPage()
    try {
      await page.evaluate(() => {
        window.__h.unproven.length = 0
      })
      await page.evaluate(
        ([paper, origins]) => window.__h.reader('s1-columns', { host: 'web', paper, origins }),
        [LATE.paper, lateOrigins()],
      )
      await waitReader(
        page,
        () => {
          const o = window.__h.readers[0].reader.state().original
          return o.s === 'open' && o.ours
        },
        'the re-open on our copy open',
      )
      release.resolve()
      await waitReader(page, () => window.__h.readers[0].reader.state().layer.s === 'refused', 'the layer refused')
      await page.evaluate(() => window.__h.readers[0].reader.do({ do: 'page', side: 'left', page: 2 }))
      await page.waitForTimeout(3000)
      const st = await page.evaluate(() => window.__h.readers[0].reader.state())
      const told = await page.evaluate(() => window.__h.unproven)
      const page2 = await leftDrawn(page, 2)
      assert(st.layer.why === 'mismatch', `the layer ${JSON.stringify(st.layer)}`)
      assert(
        told.length === 1 && told[0].catalog === LATE.head && told[0].chunk === LATE.at,
        `the host told ${JSON.stringify(told)}`,
      )
      // (the original read again from every origin with no facts: arXiv's file as served, nothing of ours over it)
      assert(
        st.original.s === 'open' && !st.original.ours && page2,
        `the original 3 s after its source was refused: ${JSON.stringify(st.original)}; the left's page 2 drawn: ${page2}`,
      )
      // the reader's retry, our server's copy right again: the head read again proves the file as served other, and our copy
      // is opened on both panes
      Object.assign(lateModes, { ours: 'right', hold: null })
      await page.evaluate(() => window.__h.readers[0].reader.do({ do: 'retry' }))
      await readerLaid(page)
      await page.evaluate(() => window.__h.readers[0].reader.do({ do: 'page', side: 'left', page: 2 }))
      await waitFor(
        page,
        () => {
          const v = document.querySelector('.axt-pane.left .pdfViewer > .page[data-page-number="2"]')
          return !!v?.hasAttribute('data-loaded') && !!v.querySelector('.canvasWrapper > canvas')
        },
        undefined,
        15_000,
      )
      const after = await page.evaluate(() => window.__h.readers[0].reader.state())
      const p = await probe(page)
      assert(
        after.original.s === 'open' && after.original.ours && after.layer.s === 'ready' && p.laidPages > 0,
        `after the retry ${JSON.stringify([after.original, after.layer, p.laidPages])}`,
      )
      return { refused: st.original, told: told[0], laid: p.laidPages }
    } finally {
      release.resolve()
      Object.assign(lateModes, { hidden: 'right', ours: 'right', hold: null })
      await context.close()
    }
  },
)
await check(
  "reader: a head the network failed to bring, the layer refused; the reader's retry reads it again from the document held and lays the pages",
  async () => {
    const catalog = docs[indexOf['s1-columns'].seg].layer.catalog
    const { page, context } = await newPage()
    try {
      // (the head's object: the network failing its ask and the client's one more, then answered)
      let asked = 0
      await context.route(`**/api/v2/o/${catalog.path}`, (route) =>
        asked++ < 2 ? route.abort('failed') : route.continue(),
      )
      await page.evaluate(() => window.__h.reader('s1-columns', { host: 'web' }))
      await waitFor(page, () => window.__h.readers[0].reader.state().layer.s === 'refused', undefined, 25_000)
      const refused = (await page.evaluate(() => window.__h.readers[0].reader.state())).layer
      assert(refused.why === 'unreachable' && asked === 2, `the layer ${JSON.stringify(refused)}, asked ${asked}`)
      await page.evaluate(() => window.__h.readers[0].reader.do({ do: 'retry' }))
      await readerLaid(page)
      const st = await page.evaluate(() => window.__h.readers[0].reader.state())
      assert(st.layer.s === 'ready' && asked === 3, `after the retry ${JSON.stringify(st.layer)}, asked ${asked}`)
      return { refused: refused.why, asked, laid: st.layer.laid }
    } finally {
      await context.close()
    }
  },
)
await check(
  'proven: a first open draws the left before the head; then every chunk held is proven, the composed document opened',
  async () => {
    Object.assign(longModes, { hidden: 'right', ours: 'right' })
    const { page, context, errors } = await newPage()
    try {
      // (the head held back by our server until the left's page 1 is drawn: the paper being prepared, no head yet)
      let release = () => {}
      const held = new Promise((r) => (release = r))
      await context.route(`**/api/v2/o/p/${LONG.seg}/fx/${LONG.head}`, async (route) => {
        await held
        await route.continue()
      })
      await longReader(page)
      await waitFor(page, () => window.__h.readers[0].reader.probe()['at.leftDrawn'] !== undefined, undefined, 25_000)
      const before = await probe(page)
      release()
      await readerLaid(page)
      const p = await probe(page)
      assert(!errors.length, errors.join('; '))
      assert(
        before['at.composedOpen'] === undefined,
        `the composed document open before the head: ${JSON.stringify(before)}`,
      )
      assert(
        p['at.leftDrawn'] < p['at.composedOpen'] && p['original.hidden.proven'] === LONG.chunks,
        `the probe ${JSON.stringify(Object.fromEntries(Object.entries(p).filter(([k]) => k.startsWith('original') || k.startsWith('at.'))))}`,
      )
      return { leftDrawn: p['at.leftDrawn'], composedOpen: p['at.composedOpen'] }
    } finally {
      await context.close()
    }
  },
)
await check(
  "proven: the download through the source: the original's bytes read from its proven chunks, no third request",
  async () => {
    Object.assign(longModes, { hidden: 'right', ours: 'right' })
    const { page, context, errors } = await newPage()
    try {
      const from = longMark()
      const r = await page.evaluate(
        ([origins, objects, head]) => window.__h.provenDownload(origins, { objects, head }),
        [longOrigins(), LONG.objects, LONG.head],
      )
      const asks = longAsks(from)
      assert(!errors.length, errors.join('; '))
      assert(r.original && r.pages > 0 && r.before === r.after, `the download read ${JSON.stringify(r)}`)
      assert(
        asks.hidden.length === 2 && asks.ours.length === 0,
        `the origins asked ${JSON.stringify({ hidden: asks.hidden.map((x) => x.range), ours: asks.ours.length })}`,
      )
      return { bytes: r.bytes, asks: asks.hidden.length }
    } finally {
      await context.close()
    }
  },
)
/** a fixture's layer as its head names it: its units, the contents' entries the reader's own rule makes of them, and how many
 *  the view counts (those not kept, whose toggle kind the toggles show by default: rows.ts viewOf's rule) */
function headLayerOf(name) {
  const f = fixtures[name]
  const head = JSON.parse(readFileSync(join(f.bundle, 'head.json'), 'utf8'))
  const units = head.units.flatMap((u) => JSON.parse(readFileSync(join(f.bundle, `${u}.units`), 'utf8')).units)
  return {
    units,
    entries: createContents(units, head).entries(),
    counted: units.filter((u) => !u.kept && kindShown(toggleKind(u))).length,
  }
}
await check(
  "contents: every heading one entry over our server's document, which names the source's units ahead of the head's: just opened, after a part is read, after the panel is closed and opened; the view's count the head's units'; the source's object never asked (staging RB1, 2026-11-13: 2608.25210v2's 25 headings listed as 50 entries)",
  async () => {
    const want = headLayerOf('s1-columns')
    const { page, context, errors } = await newPage({ path: 'chrome.html' })
    const asked = []
    page.on('request', (r) => asked.push(new URL(r.url()).pathname))
    await page.evaluate((n) => window.__c.open(n, {}), 's1-columns')
    await waitFor(
      page,
      () => (window.__c.reader?.probe().laidPages ?? 0) > 0 && window.__c.reader.state().view.outline.length > 0,
      null,
      25_000,
    )
    /** the panel's rows (their titles, whether shown), the reader's entries (their originals) and the view's count */
    const seen = () =>
      page.evaluate(() => {
        const s = window.__c.reader.state()
        const panel = document.getElementById('axt-contents')
        return {
          open: !!panel && !panel.inert,
          rows: [...(panel?.querySelectorAll('.toc-list > li') ?? [])].map(
            (li) => li.querySelector('.t')?.textContent ?? '',
          ),
          shown: [...(panel?.querySelectorAll('.toc-list > li') ?? [])].filter((li) => !li.hidden).length,
          entries: s.view.outline.map((e) => e.original),
          total: s.rows.total ?? null,
        }
      })
    const toggle = page.locator('button[aria-controls="axt-contents"]')
    await toggle.click()
    await page.waitForTimeout(200)
    const opened = await seen()
    // (a part read: the last entry gone to, its page's part read and its members placed, as a page brought near places them)
    const last = await page.evaluate(() => window.__c.reader.state().view.outline.at(-1)?.id ?? null)
    await page.evaluate((id) => window.__c.reader.do({ do: 'heading', id }), last)
    await waitFor(
      page,
      (id) => !!window.__c.reader.state().view.outline.find((e) => e.id === id)?.page,
      last,
      10_000,
    ).catch(() => undefined)
    await page.waitForTimeout(200)
    const placed = await seen()
    await toggle.click()
    await page.waitForTimeout(200)
    const closed = await seen()
    await toggle.click()
    await page.waitForTimeout(200)
    const again = await seen()
    await context.close()
    assert(!errors.length, errors.join('; '))
    const n = want.entries.length
    const once = (x) =>
      x.entries.length === n &&
      x.rows.length === n &&
      JSON.stringify(x.entries) === JSON.stringify(want.entries.map((e) => e.original))
    for (const [moment, x] of [
      ['just opened', opened],
      ['after a part is read', placed],
      ['after the panel is closed and opened', again],
    ])
      assert(x.open && once(x), `${moment}: ${n} headings wanted, ${JSON.stringify(x)}`)
    assert(!closed.open && once(closed), `closed: ${JSON.stringify(closed)}`)
    assert(opened.total === want.counted, `the view counts ${opened.total} units, the head names ${want.counted}`)
    const source = indexOf['s1-columns'].source
    assert(
      !asked.some((p) => p.endsWith(source)),
      `the source's object asked: ${asked.filter((p) => p.includes('/fx/'))}`,
    )
    return { entries: n, shown: again.shown, counted: opened.total }
  },
)
/** the contents panel as drawn: its width, where the document starts, the entries marked; each entry's level, number, its
 *  number's and title's left edges, the translation's lines, the original's, how many characters of the title's size its
 *  measure holds; and whether the list scrolls sideways */
const contentsDrawn = (page) =>
  page.evaluate(() => {
    const list = document.querySelector('#axt-contents .toc-list')
    const box = (el) => (el ? el.getBoundingClientRect() : null)
    return {
      sideways: list.scrollWidth - list.clientWidth,
      panel: document.getElementById('axt-contents').getBoundingClientRect().width,
      docLeft: document.querySelector('.doc').getBoundingClientRect().left,
      marked: document.querySelectorAll('#axt-contents [aria-current], #axt-contents [aria-selected]').length,
      entries: [...list.querySelectorAll('li')].map((li) => {
        const n = li.querySelector('.n'),
          t = li.querySelector('.t'),
          o = li.querySelector('.o')
        const lh = Number.parseFloat(getComputedStyle(t).lineHeight)
        return {
          level: Number(li.dataset.level),
          number: n?.textContent ?? null,
          nLeft: n?.textContent ? box(n).left : null,
          aLeft: box(li.querySelector('a')).left,
          tLeft: box(t).left,
          tLines: Math.round(box(t).height / lh),
          oLines: o ? Math.round(box(o).height / Number.parseFloat(getComputedStyle(o).lineHeight)) : 0,
          oCut: o ? o.scrollWidth > o.clientWidth : false,
          links: li.querySelectorAll('a').length,
          measure: box(t).width / Number.parseFloat(getComputedStyle(t).fontSize),
          texts: [n?.textContent, t.textContent, o?.textContent].filter(Boolean),
        }
      }),
    }
  })
await check(
  "contents: every heading one link of its number, its translation (two lines at most) and its original (one line); each level 12 px in from its parent, its titles on one edge, a heading of no number among them; none marked, a jump included; 240 px beside the document, over it in a window under 720 px and closed by a jump there; no sideways scroll (§6.3, the maintainer's reference of 2026-11-25 and his word of 2026-11-26)",
  async () => {
    // (AXT_LAB_FIXTURES' papers too, in Chinese; AXT_SHOTS: each drawn light, a row hovered, dark and at 320 px, and the panel's
    // markup, into .shots;
    // AXT_HOLD with AXT_HEADED: the last left open until its window is closed)
    const papers = [['s1-columns', 'de'], ...checkedNames.filter((n) => fixtures[n].face).map((n) => [n, 'zh'])]
    const out = {}
    if (process.env.AXT_SHOTS) mkdirSync(join(HERE, '.shots'), { recursive: true })
    for (const [name, target] of papers) {
      const { page, context, errors } = await chromeLaid(name, { ui: 'zh-CN', target })
      await waitFor(page, () => window.__c.reader.state().rows.s === 'complete', null, 30_000).catch(() => undefined)
      await page.locator('button[aria-controls="axt-contents"]').click()
      // (a heading gone to by a press on its row: nothing stays marked)
      const rowsOf = page.locator('#axt-contents a')
      const n = await rowsOf.count()
      await rowsOf.nth(Math.min(n - 1, 3)).click()
      await page.mouse.move(900, 600)
      await page.waitForTimeout(600)
      const drawn = await contentsDrawn(page)
      const name1 = await rowsOf.nth(Math.min(n - 1, 1)).ariaSnapshot()
      const shot = async (tag) => {
        if (!process.env.AXT_SHOTS) return
        const b = await page.locator('#axt-contents').boundingBox()
        await page.screenshot({
          path: join(HERE, '.shots', `contents-${name}-${tag}.png`),
          clip: { x: 0, y: 0, width: b.x + b.width + 24, height: b.y + b.height },
        })
      }
      await shot('light')
      // (and its markup and entries, which a page of its own draws with the reader's sheet beside other widths and designs)
      if (process.env.AXT_SHOTS) {
        const { writeFileSync } = await import('node:fs')
        writeFileSync(
          join(HERE, '.shots', `contents-${name}.html`),
          await page.evaluate(() => document.getElementById('axt-contents').outerHTML),
        )
        writeFileSync(
          join(HERE, '.shots', `contents-${name}.json`),
          JSON.stringify(await page.evaluate(() => window.__c.reader.state().view.outline)),
        )
      }
      await rowsOf.nth(Math.min(n - 1, 2)).hover()
      await page.waitForTimeout(150)
      await shot('hover')
      await page.mouse.move(900, 600)
      await page.evaluate(() => window.__c.controller.setPrefs({ theme: 'dark', dim: false }))
      await page.waitForTimeout(300)
      await shot('dark')
      await page.evaluate(() => window.__c.controller.setPrefs({ theme: 'light' }))
      await page.setViewportSize({ width: 320, height: 640 })
      await page.waitForTimeout(400)
      const narrow = await contentsDrawn(page)
      if (process.env.AXT_SHOTS) await page.screenshot({ path: join(HERE, '.shots', `contents-${name}-320.png`) })
      // (laid over the document there, the contents close on a jump)
      await rowsOf.first().click()
      await page.waitForTimeout(300)
      const closedOnJump = await page.evaluate(() => !document.documentElement.hasAttribute('data-axt-contents'))
      // (the focus then: on the heading's page where the side read holds a target for it, else on the contents button; and
      // Escape, the contents opened again, closes them with the focus on their button)
      await page.waitForTimeout(600)
      const focusOf = () =>
        page.evaluate(() => {
          const f = document.activeElement
          return f?.closest('.doc')
            ? 'page'
            : f?.matches('button[aria-controls="axt-contents"]')
              ? 'button'
              : (f?.tagName ?? null)
        })
      const jumpFocus = await focusOf()
      await page.locator('button[aria-controls="axt-contents"]').click()
      await rowsOf.nth(1).focus()
      await page.keyboard.press('Escape')
      await page.waitForTimeout(300)
      const escaped = [
        await page.evaluate(() => document.documentElement.hasAttribute('data-axt-contents')),
        await focusOf(),
      ]
      // (the translation read alone, its laid pages a focus target: a jump takes the focus to the heading's page)
      await page.evaluate(() => window.__c.controller.setDisplay('translation'))
      await page.waitForTimeout(400)
      await page.locator('button[aria-controls="axt-contents"]').click()
      await rowsOf.nth(Math.min(n - 1, 4)).press('Enter')
      await page.waitForTimeout(1200)
      const pageFocus = await focusOf()
      await page.evaluate(() => window.__c.controller.setDisplay('bilingual'))
      if (process.env.AXT_HOLD && process.env.AXT_HEADED && name === papers.at(-1)[0]) {
        await page.setViewportSize({ width: 1400, height: 900 })
        console.log(`holding ${name} open: close its window to go on`)
        await page.waitForEvent('close', { timeout: 0 })
      }
      await context.close()
      assert(!errors.length, `${name}: ${errors.join('; ')}`)
      const es = drawn.entries
      const near = (a, b) => a !== null && b !== null && Math.abs(a - b) < 0.75
      // (each level's titles on one edge; each entry 12 px in from its parent)
      for (const lv of [1, 2, 3]) {
        const at = es.filter((e) => e.level === lv)
        assert(
          at.every((e) => near(e.tLeft, at[0].tLeft)),
          `${name}: level ${lv}'s titles on ${[...new Set(at.map((e) => e.tLeft))]}`,
        )
      }
      for (const [k, e] of es.entries()) {
        const parent = es.slice(0, k).findLast((x) => x.level < e.level)
        if (parent)
          assert(
            near(e.aLeft, parent.aLeft + 12 * (e.level - parent.level)),
            `${name}: entry ${k} at ${e.aLeft}, its parent at ${parent.aLeft}`,
          )
      }
      assert(
        es.every((e) => e.links === 1 && e.tLines <= 2 && e.oLines <= 1),
        `${name}: ${JSON.stringify(es.filter((e) => e.links !== 1 || e.tLines > 2 || e.oLines > 1))}`,
      )
      assert(drawn.marked === 0 && narrow.marked === 0, `${name}: ${drawn.marked} entries marked after a jump`)
      assert(
        drawn.panel === 240 && drawn.docLeft === 240,
        `${name}: the contents ${drawn.panel} px, the document from ${drawn.docLeft}`,
      )
      assert(
        narrow.panel === 240 && narrow.docLeft === 0 && closedOnJump,
        `${name}: at 320 px the contents ${narrow.panel} px, the document from ${narrow.docLeft}, closed on a jump: ${closedOnJump}`,
      )
      assert(
        ['page', 'button'].includes(jumpFocus),
        `${name}: after a jump over the document the focus is on ${jumpFocus}`,
      )
      assert(escaped[0] === false && escaped[1] === 'button', `${name}: Escape leaves the contents ${escaped}`)
      assert(pageFocus === 'page', `${name}: after a jump in the translation alone the focus is on ${pageFocus}`)
      assert(
        drawn.sideways <= 0 && narrow.sideways <= 0,
        `${name}: the list scrolls sideways by ${drawn.sideways} / ${narrow.sideways} px`,
      )
      // (the link's name: its number, the translation, then the original)
      const e1 = es[Math.min(n - 1, 1)]
      const linkName = /- link "([^"]*)"/.exec(name1)?.[1] ?? null
      assert(
        e1.texts.length >= 2 && linkName === e1.texts.join(' '),
        `${name}: the link's name ${linkName}, its entry's words ${JSON.stringify(e1.texts)}`,
      )
      const chars = (lv) => es.filter((e) => e.level === lv).map((e) => Math.round(e.measure * 10) / 10)[0] ?? null
      out[name] = {
        entries: es.length,
        numbered: es.filter((e) => e.number).length,
        twoLines: es.filter((e) => e.tLines === 2).length,
        cut: es.filter((e) => e.oCut).length,
        chars: [chars(1), chars(2), chars(3)],
        jumpFocus,
        name: name1.trim(),
      }
    }
    return out
  },
)
await check(
  "rows made here: the units the head names handed to the translator, each once, and the context's abstract once; the source's units our server's document names ahead of them never read (staging RB1, 2026-11-13)",
  async () => {
    const want = headLayerOf('s1-columns')
    const { page, context, errors } = await newPage()
    await page.evaluate(() => window.__h.reader('s1-columns', { host: 'ext' }))
    await readerLaid(page)
    await waitFor(page, () => window.__h.readers[0].reader.state().rows.s === 'complete', null, 20_000)
    const x = await page.evaluate(() => ({
      translated: window.__h.readers[0].translated,
      asked: window.__h.readers[0].asked.map((a) => a.url),
      total: window.__h.readers[0].reader.state().rows.total,
    }))
    await context.close()
    assert(!errors.length, errors.join('; '))
    const ids = want.units.filter((u) => !u.kept).map((u) => u.id)
    const first = x.translated[0]
    assert(
      first && first.ids.length === new Set(first.ids).size && [...first.ids].sort().join() === [...ids].sort().join(),
      `the first call: ${first?.ids.length} units (${new Set(first?.ids).size} ids), the head's ${ids.length}`,
    )
    const abstract = plainOf(want.units.find((u) => u.kind === 'abstract').content)
    const lead = abstract.slice(0, 32)
    assert(
      (first.context?.abstract ?? '').split(lead).length === 2,
      `the context's abstract holds its first words ${(first.context?.abstract ?? '').split(lead).length - 1} times`,
    )
    assert(x.total === want.counted, `the view counts ${x.total} units, the head names ${want.counted}`)
    const source = indexOf['s1-columns'].source
    assert(
      !x.asked.some((u) => u.endsWith(source)),
      `the source's object asked: ${x.asked.filter((u) => u.includes('/fx/'))}`,
    )
    return { asked: first.ids.length, calls: x.translated.length, counted: x.total }
  },
)
await check('reader: a paper being prepared, opened and followed to its layer (website host)', async () => {
  const seg = indexOf['s2-splits'].seg
  modes[seg] = { kind: 'not-opened', prepareMs: 600 }
  const { page, context, errors } = await newPage()
  await page.evaluate(() => window.__h.reader('s2-splits', { host: 'web' }))
  // (the layer's states as the reader told them, every one from its first: a poll's samples missed the preparing of a loaded
  // machine, its first one already past it, 2026-11-13)
  await waitFor(page, () => window.__h.readers[0].reader.state().layer.s === 'ready', null, 20_000).catch(
    () => undefined,
  )
  const seen = new Set(await page.evaluate(() => window.__h.readers[0].layers))
  await readerLaid(page)
  await context.close()
  delete modes[seg]
  // (the follow's 404 of a paper not opened is the browser's console line, and expected)
  assert(!errors.filter((e) => !/status of 404/.test(e)).length, errors.join('; '))
  const opens = v2log.filter((x) => x.what === 'open' && x.ask.paper === '2600.00003')
  assert(opens.length === 1 && opens[0].ask.target === 'de', `opens ${JSON.stringify(opens)}`)
  assert(seen.has('preparing') && seen.has('ready'), `layer states ${[...seen]}`)
  return { layer: [...seen] }
})
await check(
  'reader: a stale layer (another build than our server runs) with no run of the target: opened once, after the first follow; the old layer drawn and followed meanwhile; the new catalog, its own parts and its rows taken when they land (staging, 2026-11-08)',
  async () => {
    const seg = indexOf['s2-splits'].seg
    modes[seg] = { kind: 'stale', prepareMs: 1500 }
    const from = v2log.length
    try {
      const { page, context, errors } = await newPage()
      await page.evaluate(() => window.__h.reader('s2-splits', { host: 'web' }))
      const seen = []
      const t0 = Date.now()
      for (;;) {
        const s = await page.evaluate(() => {
          const r = window.__h.readers[0].reader
          return { layer: r.state().layer.s, rows: r.state().rows.s, laid: r.probe().laidPages }
        })
        if (seen.at(-1) !== s.layer) seen.push(s.layer)
        if (s.rows === 'complete' && s.laid > 0) break
        if (Date.now() - t0 > 25_000)
          throw new Error(`not laid in 25 s: ${JSON.stringify({ s, seen, v2: v2log.slice(from).map((x) => x.what) })}`)
        await page.waitForTimeout(50)
      }
      const asked = await page.evaluate(() => window.__h.readers[0].asked.map((a) => a.url))
      // (the layer's states as the reader told them, every one from its first: the loop's polls began, on a loaded machine, with
      // the old layer already in, 2026-11-13)
      const told = await page.evaluate(() => window.__h.readers[0].layers)
      // (what the composer laid the new catalog's pages from: the parts it was given, as the engine's lay is handed them)
      const lays = await page.evaluate(() => {
        const marks = window.__h.marks
        const gen = Math.max(...marks.filter((m) => m.what === 'lay-asked').map((m) => m.gen))
        return marks.filter((m) => m.what === 'lay' && m.gen === gen).map((m) => [m.page, m.members])
      })
      await context.close()
      assert(!errors.length, errors.join('; '))
      const mine = v2log.slice(from).filter((x) => x.what === 'open' || x.seg === seg)
      const opens = mine.filter((x) => x.what === 'open')
      assert(opens.length === 1 && opens[0].ask.target === 'de', `opens ${JSON.stringify(opens)}`)
      assert(mine[0]?.what === 'follow', `the follow first: ${JSON.stringify(mine.slice(0, 2))}`)
      // (the old layer kept while the paper is prepared again: ready from its first document on, never let go)
      assert(told.join() === 'none,ready', `layer states ${told}`)
      // (the new catalog's pages laid from its own parts, never from the parts of the head before: staging, 1706.03762v7)
      const fresh = [rebuilt[seg].catalog.sha256, ...rebuilt[seg].parts]
      const unread = fresh.filter((d) => !asked.some((u) => u.endsWith(d)))
      assert(!unread.length, `the new layer's objects not read: ${unread}`)
      assert(
        lays.length && lays.every(([n, k]) => k === rebuilt[seg].members[n]),
        `the new catalog's pages laid from the parts before: ${JSON.stringify({ lays, members: rebuilt[seg].members })}`,
      )
      return { layer: told, follows: mine.length - opens.length, parts: rebuilt[seg].parts.length }
    } finally {
      delete modes[seg]
    }
  },
)
await check(
  "reader: a stale layer under the extension's host (rows made here): opened once naming no target, after the first follow; followed while the paper is prepared again, the old layer drawn meanwhile; the new catalog taken when it lands and laid from its own parts (#634 review)",
  async () => {
    const seg = indexOf['s2-splits'].seg
    modes[seg] = { kind: 'stale', prepareMs: 1500 }
    const from = v2log.length
    const fresh = [rebuilt[seg].catalog.sha256, ...rebuilt[seg].parts]
    try {
      const { page, context, errors } = await newPage()
      await page.evaluate(() => window.__h.reader('s2-splits', { host: 'ext' }))
      const seen = []
      const t0 = Date.now()
      for (;;) {
        const s = await page.evaluate(() => {
          const x = window.__h.readers[0]
          const marks = window.__h.marks
          const gen = Math.max(0, ...marks.filter((m) => m.what === 'lay-asked').map((m) => m.gen))
          return {
            layer: x.reader.state().layer.s,
            rows: x.reader.state().rows.s,
            laid: x.reader.probe().laidPages,
            asked: x.asked.map((a) => a.url),
            lays: marks.filter((m) => m.what === 'lay' && m.gen === gen).map((m) => [m.page, m.members]),
          }
        })
        if (seen.at(-1) !== s.layer) seen.push(s.layer)
        const unread = fresh.filter((d) => !s.asked.some((u) => u.endsWith(d)))
        // (rows made here end over the old layer before the new one lands: done once the new catalog's pages are laid)
        const laidNew = s.lays.length && s.lays.every(([n, k]) => k === rebuilt[seg].members[n])
        if (!unread.length && laidNew && s.rows === 'complete' && s.laid > 0) break
        if (Date.now() - t0 > 25_000)
          throw new Error(
            `the new catalog not laid in 25 s: ${JSON.stringify({ layer: s.layer, rows: s.rows, laid: s.laid, unread: unread.length, seen, v2: v2log.slice(from).map((x) => x.what) })}`,
          )
        await page.waitForTimeout(50)
      }
      // (the layer's states as the reader told them, every one from its first, as in the check above)
      const told = await page.evaluate(() => window.__h.readers[0].layers)
      await context.close()
      assert(!errors.length, errors.join('; '))
      const mine = v2log.slice(from).filter((x) => x.what === 'open' || x.seg === seg)
      const opens = mine.filter((x) => x.what === 'open')
      assert(opens.length === 1 && opens[0].ask.target === null, `opens ${JSON.stringify(opens)}`)
      assert(mine[0]?.what === 'follow', `the follow first: ${JSON.stringify(mine.slice(0, 2))}`)
      assert(
        mine.every((x) => x.what === 'open' || !/[?&]t=/.test(x.query)),
        `a target named: ${JSON.stringify(mine)}`,
      )
      // (the old layer kept while the paper is prepared again: ready from its first document on, never let go)
      assert(told.join() === 'none,ready', `layer states ${told}`)
      return { layer: told, follows: mine.length - opens.length, parts: rebuilt[seg].parts.length }
    } finally {
      delete modes[seg]
    }
  },
)
await check(
  'reader: a release while the tab shows the layer (our server offers it no more): the page shown again hears no layer, keeps the one it shows while the paper is prepared again, and takes the new catalog when it lands; a new visit sees the prepare',
  async () => {
    const seg = indexOf['s2-splits'].seg
    const m = { kind: 'released', prepareMs: 1500 }
    modes[seg] = m
    const from = v2log.length
    try {
      const { page, context, errors } = await newPage()
      await page.evaluate(() => window.__h.reader('s2-splits', { host: 'web' }))
      await readerLaid(page)
      // (the release; then the page hidden and shown again: a new follow, as a tab looked at again starts one)
      m.released = true
      await page.evaluate(() => {
        let state = 'hidden'
        Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => state })
        document.dispatchEvent(new Event('visibilitychange'))
        state = 'visible'
        setTimeout(() => document.dispatchEvent(new Event('visibilitychange')), 50)
      })
      const fresh = [rebuilt[seg].catalog.sha256, ...rebuilt[seg].parts]
      const t0 = Date.now()
      for (;;) {
        const s = await page.evaluate(() => {
          const marks = window.__h.marks
          const gen = Math.max(0, ...marks.filter((x) => x.what === 'lay-asked').map((x) => x.gen))
          return {
            asked: window.__h.readers[0].asked.map((a) => a.url),
            lays: marks.filter((x) => x.what === 'lay' && x.gen === gen).map((x) => [x.page, x.members]),
          }
        })
        const unread = fresh.filter((d) => !s.asked.some((u) => u.endsWith(d)))
        if (!unread.length && s.lays.length && s.lays.every(([n, k]) => k === rebuilt[seg].members[n])) break
        if (Date.now() - t0 > 25_000)
          throw new Error(
            `the new catalog not laid in 25 s: ${JSON.stringify({ unread: unread.length, v2: v2log.slice(from).map((x) => x.what) })}`,
          )
        await page.waitForTimeout(50)
      }
      const told = await page.evaluate(() => window.__h.readers[0].layers)
      await context.close()
      const mine = v2log.slice(from).filter((x) => x.what === 'open' || x.seg === seg)
      const opens = mine.filter((x) => x.what === 'open')
      // (a new visit while the paper is prepared again: no layer shown, the prepare)
      m.opened = performance.now()
      const next = await newPage()
      await next.page.evaluate(() => window.__h.reader('s2-splits', { host: 'web' }))
      await waitFor(next.page, () => window.__h.readers[0].reader.state().layer.s === 'preparing', undefined, 10_000)
      await next.context.close()
      assert(!errors.length, errors.join('; '))
      assert(opens.length === 1 && opens[0].ask.target === 'de', `opens ${JSON.stringify(opens)}`)
      // (the layer shown kept from its first document on, never let go to the prepare)
      assert(told.join() === 'none,ready', `layer states ${told}`)
      return { layer: told, follows: mine.length - opens.length, parts: rebuilt[seg].parts.length }
    } finally {
      delete modes[seg]
    }
  },
)
await check(
  'reader: the page put away into the back-forward cache: our server not followed while away, followed anew once shown from it, the panes kept; a page that navigates away and back restored from the cache where the browser keeps it (L11 third round, item 8)',
  async () => {
    const seg = indexOf['s1-columns'].seg
    modes[seg] = { kind: 'not-opened', prepareMs: 120_000 }
    try {
      const { page, context, errors } = await newPage()
      await page.evaluate(() => window.__h.reader('s1-columns', { host: 'web' }))
      await waitFor(page, () => window.__h.readers[0].reader.state().layer.s === 'preparing', null, 20_000)
      const follows = () => v2log.filter((x) => x.what === 'follow' && x.seg === seg).length
      // (our server polled every 2 s while the paper is prepared)
      const a = follows()
      await page.waitForTimeout(4500)
      const live = follows() - a
      await page.evaluate(() => dispatchEvent(new PageTransitionEvent('pagehide', { persisted: true })))
      const b = follows()
      await page.waitForTimeout(6000)
      const away = follows() - b
      await page.evaluate(() => dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })))
      await page.waitForTimeout(1000)
      const back = follows() - b - away
      const drawn = await page.evaluate(() => document.querySelectorAll('canvas').length)
      // (a reading, not a gate: a real visit away and back, restored from the cache or loaded again as the browser keeps the page;
      // Playwright's Chromium loaded it again on the runs of 2026-11-07, so the events above are dispatched by hand)
      await page.evaluate(() => {
        window.__kept = true
        addEventListener('pageshow', (e) => {
          window.__persisted = e.persisted
        })
      })
      await page.goto(`${server.origin}/chrome.html`)
      await page.goBack()
      const cached = await page.evaluate(() => ({ kept: !!window.__kept, persisted: window.__persisted ?? null }))
      await context.close()
      assert(!errors.filter((e) => !/status of 404/.test(e)).length, errors.join('; '))
      assert(live >= 1 && away === 0 && back >= 1 && drawn > 0, JSON.stringify({ live, away, back, drawn }))
      return { live, away, back, drawn, cached }
    } finally {
      delete modes[seg]
    }
  },
)
/** a fixture opened with no engine (the reader's own typesetter), laid; what is drawn, the moments, the site's files asked */
async function typesetLaid(name, target, o = {}) {
  const from = siteLog.length
  const { page, context, errors } = await newPage(o)
  await page.evaluate(([n, t]) => window.__h.reader(n, { host: 'web', typeset: true, target: t }), [name, target])
  await waitFor(page, () => (window.__h.readers[0].reader.probe().laidPages ?? 0) > 0, null, 60_000)
  await waitFor(page, () => document.querySelectorAll('.axt-over > svg').length > 0, null, 10_000).catch(() => {})
  const p = await probe(page)
  const drawn = await page.evaluate(() => {
    const svg = [...document.querySelectorAll('.axt-over > svg')]
    return {
      overlays: svg.length,
      words: svg
        .map((s) => s.textContent ?? '')
        .join(' ')
        .replace(/\s+/g, ' ')
        .slice(0, 200),
      faces: [...document.fonts].filter((f) => f.family.replace(/"/g, '').startsWith('axt-') && f.status === 'loaded')
        .length,
    }
  })
  return { page, context, errors, p, drawn, asked: () => siteLog.slice(from) }
}
await check(
  "reader: no engine given, the reader's own typesetter: the fixture's pages laid by layPage over our site's faces and patterns, the translation drawn; a toggle lays them again (the coordinator's priority of 2026-11-07)",
  async () => {
    if (!siteHas) return { skipped: siteNone }
    const { page, context, errors, p, drawn, asked } = await typesetLaid('s1-columns', 'de')
    // (a toggle: the pages laid again, under the rules that leave what it leaves)
    const laysBefore = Number(p.lays ?? 0)
    await page.evaluate(() =>
      window.__h.readers[0].reader.do({
        do: 'set',
        prefs: { classes: { figures: false, tables: true, heads: true, references: true, names: false } },
      }),
    )
    await page.waitForTimeout(1500)
    const after = await probe(page)
    await context.close()
    assert(!errors.length, errors.join('; '))
    assert(drawn.overlays > 0 && /[a-zäöüß]{4}/i.test(drawn.words) && drawn.faces > 0, JSON.stringify(drawn))
    assert(
      asked().includes('/static-fonts/index.json') && asked().some((u) => u.startsWith('/hyph/de')),
      JSON.stringify(asked()),
    )
    assert(
      Number(after.lays) > laysBefore && Number(after.laidPages) > 0,
      `the toggle: ${laysBefore} → ${JSON.stringify(after)}`,
    )
    return {
      firstLaidMs: p['at.firstLaid'],
      leftDrawnMs: p['at.leftDrawn'],
      laidPages: p.laidPages,
      faces: drawn.faces,
      asked: asked().length,
      lays: [laysBefore, after.lays],
      words: drawn.words.slice(0, 80),
    }
  },
)
for (const name of checkedNames.filter((n) => !existsSync(join(FIX, n)))) {
  await check(
    `reader: no engine given, the reader's own typesetter on a corpus paper (${name}, zh): laid, drawn`,
    async () => {
      if (!siteHas) return { skipped: siteNone }
      const { context, errors, p, drawn, asked } = await typesetLaid(name, 'zh')
      await context.close()
      assert(!errors.filter((e) => !/status of 404/.test(e)).length, errors.join('; '))
      assert(drawn.overlays > 0 && /\p{Script=Han}/u.test(drawn.words) && drawn.faces > 0, JSON.stringify(drawn))
      return {
        firstLaidMs: p['at.firstLaid'],
        composedOpenMs: p['at.composedOpen'],
        codeMs: p['at.code'],
        leftDrawnMs: p['at.leftDrawn'],
        laidPages: p.laidPages,
        faces: drawn.faces,
        asked: asked().length,
        slicesAsked: asked().filter((u) => u.endsWith('.woff2')).length,
        words: drawn.words.slice(0, 40),
      }
    },
  )
  await check(
    `reader: the typesetter's first page while the target's rows arrive (${name}, zh, ${DELTAS} deltas): laid before the last row is in`,
    async () => {
      if (!siteHas) return { skipped: siteNone }
      const seg = indexOf[name].seg
      const every = Number(process.env.AXT_DELTA_MS ?? 1000)
      modes[seg] = { kind: 'deltas', every }
      const from = siteLog.length
      const { page, context, errors } = await newPage()
      try {
        await page.evaluate(([n]) => window.__h.reader(n, { host: 'web', typeset: true, target: 'zh' }), [name])
        // (the reader's own moments, and when its rows were complete, read each 50 ms)
        let rowsAt = null,
          slicesAtLaid = null
        for (const until = Date.now() + 120_000; Date.now() < until; ) {
          const p = await probe(page)
          if (rowsAt === null && p.rows === 'complete')
            rowsAt = Math.round(await page.evaluate(() => performance.now()))
          if (p.laidPages > 0 && slicesAtLaid === null)
            slicesAtLaid = siteLog.slice(from).filter((u) => u.endsWith('.woff2')).length
          if (p.laidPages > 0 && rowsAt !== null) break
          await page.waitForTimeout(50)
        }
        const p = await probe(page)
        assert(!errors.filter((e) => !/status of 404/.test(e)).length, errors.join('; '))
        assert(p.laidPages > 0, JSON.stringify(p))
        // (the rows ended and the first page laid before: a page laid only once the run is over is what this holds against.
        // Not on a shaped link (AXT_LINK), a measurement: there the composed document itself opens about as the rows end,
        // the harness's PDF.js worker read twice, no-store, at the shaped rate)
        assert(rowsAt !== null, `the rows never ended: ${JSON.stringify(p)}`)
        const open = p['at.open']
        assert(
          LINK || p['at.firstLaid'] < rowsAt - open,
          `the first page laid at ${p['at.firstLaid']} ms, once the rows had ended (${rowsAt - open} ms)`,
        )
        return {
          firstLaidMs: p['at.firstLaid'],
          rowsCompleteMs: rowsAt - open,
          composedOpenMs: p['at.composedOpen'],
          slicesAtLaid,
          deltasTold: modes[seg].told,
        }
      } finally {
        await context.close()
        delete modes[seg]
      }
    },
  )
}
/** the ink of a region of the page as shown: the sum over its device pixels of 1 - luma (Rec. 709), its screenshot decoded in
 *  the page */
async function inkIn(page, clip) {
  const buf = await page.screenshot({ clip })
  return page.evaluate(async (b64) => {
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))
    const bmp = await createImageBitmap(new Blob([bytes], { type: 'image/png' }))
    const c = new OffscreenCanvas(bmp.width, bmp.height)
    const x = c.getContext('2d')
    x.drawImage(bmp, 0, 0)
    const d = x.getImageData(0, 0, bmp.width, bmp.height).data
    let ink = 0
    for (let i = 0; i < d.length; i += 4) ink += 1 - (0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]) / 255
    return ink
  }, buf.toString('base64'))
}
/** the fewest lines the weight check measures on a page: under it, the page does not speak for the overlay's ink */
const INK_LINES_LEAST = 3
/** the targets set in the CJK faces: their runs of the target's script are Han, kana or Hangul, any other target's Latin */
const CJK_TARGET = /^(zh|ja|ko)(-|$)/
/** the ink of laid page 1's overlay lines as drawn, each against the same runs drawn by a canvas's fillText (as PDF.js draws a
 *  page's text) in their computed faces, sizes and fills at their places: a line's own ink, what the page shows with it alone
 *  of the overlay's text less what it shows with none (`under`, the page's own ink in the line's box). Page 1's own overlay
 *  (its slot's: the stack numbers its slots), once it is in place, and that one element through every step: the first overlay
 *  in the document is whichever page was drawn first, and a page 2 that asks fewer face slices than page 1 is drawn first
 *  (2609.26457v1: the check chose from page 2's running head and measured page 1's title by its index; lane harness-weight,
 *  2026-11-13). `lines`: the regular expressions of the lines measured (the first line each matches); else the six longest
 *  lines of eight characters or more, drawn upright in no small capitals, that carry a run of the target's script naming no
 *  fill of its own (none, or the layer's CJK ink): the runs the ink rule governs, where a run the PDF colours is drawn in the
 *  PDF's colour and says nothing of the layer's. `offered`: every upright line of eight characters or more, its runs' own
 *  fills and whether it qualifies; `held`: the element measured is still page 1's overlay at the end */
async function linesInk(page, target, lines = null) {
  await waitFor(page, () => !!document.querySelector('[data-page-number="1"] .axt-over > svg'), null, 30_000)
  const { chosen, offered } = await page.evaluate(
    async ([res, cjkTarget]) => {
      await document.fonts.ready
      await new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(ok)))
      const svg = document.querySelector('[data-page-number="1"] .axt-over > svg')
      window.__inkSvg = svg
      const texts = [...svg.querySelectorAll('text')]
      const plain = (t) =>
        !t.hasAttribute('transform') &&
        [...t.querySelectorAll('tspan')].every((s) => getComputedStyle(s).fontVariantCaps === 'normal')
      const chars = (t) => [...t.textContent].filter((c) => /\S/u.test(c)).length
      const cjk = (s) => /[\p{sc=Han}\p{sc=Hira}\p{sc=Kana}\p{sc=Hang}]/u.test(s)
      const latin = (s) => /[\p{sc=Latn}\p{Nd}]/u.test(s) && !cjk(s)
      const inked = (s) =>
        (s.getAttribute('fill') === null || s.getAttribute('fill') === '#141414') &&
        (cjkTarget ? cjk(s.textContent) : latin(s.textContent))
      const offered = texts
        .map((t, k) => ({ k, n: chars(t), t }))
        .filter(({ n, t }) => n >= 8 && plain(t))
        .map(({ k, n, t }) => ({
          k,
          n,
          text: t.textContent.trim().slice(0, 24),
          fills: [...new Set([...t.querySelectorAll('tspan')].map((s) => s.getAttribute('fill')))],
          inked: [...t.querySelectorAll('tspan')].some(inked),
        }))
      if (res)
        return {
          chosen: res.map((r) => texts.findIndex((t) => new RegExp(r, 'u').test(t.textContent))).filter((k) => k >= 0),
          offered,
        }
      return {
        chosen: offered
          .filter((o) => o.inked)
          .sort((a, b) => b.n - a.n)
          .slice(0, 6)
          .map((o) => o.k),
        offered,
      }
    },
    [lines, CJK_TARGET.test(target)],
  )
  const out = []
  for (const k of chosen) {
    const clip = await page.evaluate(async (k) => {
      const t = window.__inkSvg.querySelectorAll('text')[k]
      t.scrollIntoView({ block: 'center' })
      await new Promise((ok) => setTimeout(ok, 300))
      const r = t.getBoundingClientRect()
      return {
        x: Math.floor(r.left) - 2,
        y: Math.floor(r.top) - 2,
        width: Math.ceil(r.width) + 4,
        height: Math.ceil(r.height) + 4,
      }
    }, k)
    // (the overlay's lines shown: none (-1), line k alone, or all again (null))
    const show = (only) =>
      page.evaluate((only) => {
        const texts = window.__inkSvg.querySelectorAll('text')
        texts.forEach((t, i) => {
          t.style.visibility = only === null ? '' : i === only ? 'visible' : 'hidden'
        })
      }, only)
    await show(-1)
    const none = await inkIn(page, clip)
    await show(k)
    const svg = await inkIn(page, clip)
    await show(null)
    const canvas = await page.evaluate(
      ([k, clip]) => {
        const svg = window.__inkSvg
        const t = svg.querySelectorAll('text')[k]
        const box = svg.getBoundingClientRect(),
          u = box.width / svg.viewBox.baseVal.width,
          d = devicePixelRatio
        const c = document.createElement('canvas')
        c.width = Math.round(clip.width * d)
        c.height = Math.round(clip.height * d)
        const x = c.getContext('2d', { alpha: false })
        x.fillStyle = '#fff'
        x.fillRect(0, 0, c.width, c.height)
        for (const s of t.querySelectorAll('tspan')) {
          const cs = getComputedStyle(s)
          x.font = `${cs.fontStyle} ${cs.fontWeight} ${Number(s.getAttribute('font-size')) * u * d}px ${cs.fontFamily}`
          x.fillStyle = cs.fill
          const xs = (s.getAttribute('x') ?? '0').trim().split(/\s+/).map(Number),
            y = (box.top + Number(s.getAttribute('y')) * u - clip.y) * d
          const at = (v) => (box.left + v * u - clip.x) * d
          if (xs.length > 1)
            for (const [i, ch] of [...s.textContent].entries()) x.fillText(ch, at(xs[i] ?? xs.at(-1)), y)
          else x.fillText(s.textContent, at(xs[0]), y)
        }
        const px = x.getImageData(0, 0, c.width, c.height).data
        let ink = 0
        for (let i = 0; i < px.length; i += 4)
          ink += 1 - (0.2126 * px[i] + 0.7152 * px[i + 1] + 0.0722 * px[i + 2]) / 255
        // (each run's script and ink: a run of Han, kana or Hangul, one of Latin letters or digits and none of those, its own
        // fill attribute where it names one)
        const runs = [...t.querySelectorAll('tspan')].map((s) => ({
          cjk: /[\p{sc=Han}\p{sc=Hira}\p{sc=Kana}\p{sc=Hang}]/u.test(s.textContent),
          latin:
            /[\p{sc=Latn}\p{Nd}]/u.test(s.textContent) &&
            !/[\p{sc=Han}\p{sc=Hira}\p{sc=Kana}\p{sc=Hang}]/u.test(s.textContent),
          own: s.getAttribute('fill'),
          fill: getComputedStyle(s).fill,
        }))
        return {
          ink,
          text: t.textContent.trim().slice(0, 24),
          fill: getComputedStyle(t.querySelector('tspan')).fill,
          runs,
        }
      },
      [k, clip],
    )
    out.push({
      text: canvas.text,
      fill: canvas.fill,
      runs: canvas.runs,
      svg: Math.round(svg - none),
      canvas: Math.round(canvas.ink),
      under: Math.round(none),
    })
  }
  const state = await page.evaluate(() => ({
    decided: document.querySelector('.axt-reader').getAttribute('data-axt-layer-text'),
    rendering: getComputedStyle(window.__inkSvg).textRendering,
    held:
      window.__inkSvg.isConnected &&
      window.__inkSvg === document.querySelector('[data-page-number="1"] .axt-over > svg'),
  }))
  const sum = (f) => out.reduce((a, l) => a + l[f], 0)
  return { ...state, ratio: +(sum('svg') / Math.max(1, sum('canvas'))).toFixed(3), lines: out, offered }
}
await check(
  "compose: the overlay's text drawn at the weight a canvas draws it (PDF.js's page's own), in the layer's ink, the PDF's black, a CJK run today's #141414: geometricPrecision, or auto where the reader's fixed probe in a served face lays out alike under both, decided once a reader (docs/PDF-READER.md §11.8; the maintainer's report of 2026-11-08: lighter than today's)",
  async () => {
    if (!siteHas) return { skipped: siteNone }
    const out = {}
    const corpus = checkedNames.filter((n) => !existsSync(join(FIX, n)))
    for (const [name, target] of [['s1-columns', 'de'], ...corpus.map((n) => [n, 'zh'])]) {
      const { page, context, errors } = await typesetLaid(name, target, {
        dpr: 2,
        viewport: { width: 1600, height: 1000 },
      })
      const lines = process.env.AXT_INK_LINES && corpus.includes(name) ? process.env.AXT_INK_LINES.split('|') : null
      const got = await linesInk(page, target, lines)
      if (process.env.AXT_SHOTS) {
        const clip = await page.evaluate(() => {
          const svg = window.__inkSvg
          svg.scrollIntoView({ block: 'start' })
          const r = svg.getBoundingClientRect()
          return {
            x: r.x,
            y: Math.max(0, r.y),
            width: r.width,
            height: Math.min(r.height, innerHeight - Math.max(0, r.y)),
          }
        })
        await page.screenshot({ clip, path: join(HERE, '.shots', `${name}-ink-p1.png`) })
      }
      await context.close()
      assert(!errors.filter((e) => !/status of 404/.test(e)).length, errors.join('; '))
      out[name] = { ...got, target }
    }
    if (process.env.AXT_INK_OUT)
      (await import('node:fs')).writeFileSync(process.env.AXT_INK_OUT, `${JSON.stringify(out, null, 1)}\n`)
    for (const [name, got] of Object.entries(out)) {
      // (page 1's overlay, the one element measured at every step, still in place at the end: a page laid again while it was
      // measured is no measurement of what is shown)
      assert(got.held, `${name}: page 1's overlay was replaced while it was measured`)
      // (enough lines in the layer's ink: a page that offers fewer is said, what it offered with it; a line in the PDF's own
      // colour never stands in for them)
      const least = process.env.AXT_INK_LINES ? 1 : INK_LINES_LEAST
      assert(
        got.lines.length >= least,
        `${name}: page 1 offers ${got.lines.length} line(s) of 8 characters or more carrying a run of its target's script in no fill of its own, under ${least}; its upright lines of 8 or more: ${JSON.stringify(got.offered.map((o) => [o.text, o.fills, o.inked]))}`,
      )
      // (the rendering the root says is the one the overlay draws in: auto under the attribute, geometricPrecision without)
      assert(
        (got.decided === 'auto') === (got.rendering === 'auto') && /^(auto|geometricprecision)$/.test(got.rendering),
        `${name}: decided ${got.decided}, drawn in ${got.rendering}`,
      )
      // (the canvas's weight: macOS's geometricPrecision drew 0.80 of it; Chromium on Linux within 4 % under either)
      assert(
        Math.abs(got.ratio - 1) <= 0.06,
        `${name}: the overlay's ink ${got.ratio} of the canvas's ${JSON.stringify(got.lines)}`,
      )
      // (a run of no fill of its own in the layer's ink: a Latin run the PDF's own black (the owner's ruling of 2026-11-08,
      // #141414 before), a CJK run #141414, today's (his exception of 2026-11-08, typeset's display.ts CJK_INK))
      const runs = got.lines.flatMap((l) => l.runs).filter((r) => r.own === null || r.own === '#141414')
      assert(
        runs.every((r) => (r.cjk ? r.fill === 'rgb(20, 20, 20)' : !r.latin || r.fill === 'rgb(0, 0, 0)')),
        `${name}: runs of no fill of their own drawn in ${JSON.stringify(runs.filter((r) => r.cjk || r.latin).map((r) => [r.cjk ? 'cjk' : 'latin', r.fill]))}`,
      )
      assert(
        runs.some((r) => (got.target === 'de' ? r.latin : r.cjk)),
        `${name}: no run of its target's script measured`,
      )
    }
    // (each line measured: its text's start, its ink, the canvas's, and the page's own ink in its box with no overlay text)
    return Object.fromEntries(
      Object.entries(out).map(([n, g]) => [
        n,
        {
          decided: g.decided,
          rendering: g.rendering,
          ratio: g.ratio,
          lines: g.lines.map((l) => [l.text.slice(0, 16), l.svg, l.canvas, l.under]),
        },
      ]),
    )
  },
)
await check(
  "compose: the weight check measures page 1's own overlay, the same element at every step, when page 2's is drawn first (s1-columns, de: the rows of the units page 1 alone holds come 8 s after the first follow; lane harness-weight, 2026-11-13: on 2609.26457v1 page 2 was drawn first, and the check chose page 2's running head and measured page 1's title in its place)",
  async () => {
    if (!siteHas) return { skipped: siteNone }
    const seg = indexOf['s1-columns'].seg
    modes[seg] = { kind: 'late-page', page: 1, after: 8000 }
    try {
      const { page, context, errors } = await typesetLaid('s1-columns', 'de', {
        dpr: 2,
        viewport: { width: 1600, height: 1000 },
      })
      const slots = () =>
        page.evaluate(() =>
          [...document.querySelectorAll('.axt-over > svg')].map((s) =>
            s.closest('[data-page-number]')?.getAttribute('data-page-number'),
          ),
        )
      const before = await slots()
      // (where each line the measure shows alone stands: its page's slot)
      await page.evaluate(() => {
        window.__shownAlone = []
        new MutationObserver((records) => {
          for (const { target: t } of records)
            if (t.localName === 'text' && t.style.visibility === 'visible')
              window.__shownAlone.push(t.closest('[data-page-number]')?.getAttribute('data-page-number') ?? null)
        }).observe(document.body, { subtree: true, attributes: true, attributeFilter: ['style'] })
      })
      const got = await linesInk(page, 'de')
      const shown = [...new Set(await page.evaluate(() => window.__shownAlone))]
      const after = await slots()
      await context.close()
      assert(!errors.filter((e) => !/status of 404/.test(e)).length, errors.join('; '))
      // (the seeding holds: page 2's overlay in place, page 1's not, when the measure began)
      assert(
        before.includes('2') && !before.includes('1'),
        `the overlays in place when the measure began: pages ${before}`,
      )
      assert(
        shown.length === 1 && shown[0] === '1',
        `lines shown alone on pages ${JSON.stringify(shown)} (then ${after})`,
      )
      assert(got.held && got.lines.length >= INK_LINES_LEAST, `${got.lines.length} lines measured, held ${got.held}`)
      return { before, after, shown, lines: got.lines.length, ratio: got.ratio }
    } finally {
      delete modes[seg]
    }
  },
)
await check(
  "reader: the extension's host: arXiv's own PDF, rows made here, no target named to our server",
  async () => {
    const from = v2log.length
    const { page, context, errors } = await newPage()
    await page.evaluate(() => window.__h.reader('s1-columns', { host: 'ext' }))
    await readerLaid(page)
    const st = await page.evaluate(() => window.__h.readers[0].reader.state())
    const asked = await page.evaluate(() => window.__h.readers[0].asked.map((a) => a.url))
    await context.close()
    assert(!errors.length, errors.join('; '))
    const mine = v2log.slice(from)
    assert(
      asked.some((u) => u.startsWith('https://arxiv.org/pdf/2600.00002v1')),
      `the original from ${asked[0]}`,
    )
    assert(
      mine.every((x) => (x.what === 'follow' ? !/[?&]t=/.test(x.query) : x.ask.target === null)),
      `a target named: ${JSON.stringify(mine)}`,
    )
    assert(st.rows.from === 'here' && st.rows.s === 'complete', JSON.stringify(st.rows))
    return { follows: mine.length, rows: st.rows }
  },
)
await check(
  "reader: a laid page's links reached by the pointer in a host's panes; no slot keeps the left's loading mark (L11 gap 5)",
  async () => {
    const { page, context, errors } = await newPage()
    // (the host's scrollers as both hosts' chrome gives them: a .viewerContainer a pane, its own .pdfViewer, under which
    // pdf_viewer.css draws a page's loading dots over it while it is marked loading)
    await page.evaluate(() => {
      const root = document.createElement('div')
      root.style.cssText = 'position:absolute;inset:0'
      const panes = { root }
      for (const side of ['left', 'right']) {
        const el = document.createElement('div')
        el.className = `viewerContainer axt-pane ${side}`
        el.id = side
        el.append(Object.assign(document.createElement('div'), { className: 'pdfViewer' }))
        root.append(el)
        panes[side] = el
      }
      document.body.append(root)
      window.__opened = []
      window.open = (u) => {
        window.__opened.push(String(u))
        return null
      }
      window.__h.given = panes
    })
    await page.evaluate(() => window.__h.reader('s1-columns', { host: 'web', panes: window.__h.given }))
    await readerLaid(page)
    // (the laid page put in place, the left's copy before it and its frame gone by)
    await page.waitForTimeout(400)
    const seen = await page.evaluate(() => {
      const right = window.__h.given.right
      const loading = [...right.querySelectorAll('.axt-slot')]
        .filter((s) => s.classList.contains('loading') || s.classList.contains('loadingIcon'))
        .map((s) => s.dataset.pageNumber)
      const slot = right.querySelector('.axt-slot[data-page-number="1"]')
      const a = [...(slot?.querySelectorAll('.axt-over a.axt-link') ?? [])].find((x) =>
        x.getAttribute('href')?.startsWith('https:'),
      )
      const r = a?.getBoundingClientRect()
      const x = r ? r.left + r.width / 2 : 0,
        y = r ? r.top + r.height / 2 : 0
      const hit = r ? document.elementFromPoint(x, y) : null
      return {
        loading,
        href: a?.getAttribute('href') ?? null,
        at: [x, y],
        hit: hit ? `${hit.tagName}.${hit.className}` : null,
        onLink: !!a && !!hit && hit.closest('a') === a,
      }
    })
    if (seen.href) await page.mouse.click(seen.at[0], seen.at[1])
    await page.waitForTimeout(200)
    const opened = await page.evaluate(() => window.__opened)
    await context.close()
    assert(!errors.length, errors.join('; '))
    assert(!seen.loading.length, `slots still marked loading: ${seen.loading}`)
    assert(seen.href && seen.onLink, `the pointer over the link meets ${seen.hit}`)
    assert(opened.length === 1 && opened[0] === seen.href, `opened ${JSON.stringify(opened)}`)
    return { href: seen.href, opened }
  },
)
/** the host page (chrome.html): the chrome over a reader of fixture `name`, with the host's parts `o`, laid */
async function chromeLaid(name, o = {}, page0 = {}) {
  const opened = await newPage({ ...page0, path: 'chrome.html' })
  await opened.page.evaluate(([n, x]) => window.__c.open(n, x), [name, o])
  await waitFor(opened.page, () => (window.__c.reader?.probe().laidPages ?? 0) > 0, null, 25_000)
  return opened
}

// ---------------------------------------------------------------- the pages dimmed in the dark (docs/PDF-READER.md §4.3)
/** the luma (Rec. 709, 0..255) of a region of the page as shown, its screenshot decoded in the page: its darkest pixel, its
 *  lightest and its median */
async function lumaIn(page, clip, path = null) {
  const buf = await page.screenshot({ clip, ...(path ? { path } : {}) })
  return page.evaluate(async (b64) => {
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))
    const bmp = await createImageBitmap(new Blob([bytes], { type: 'image/png' }))
    const c = new OffscreenCanvas(bmp.width, bmp.height)
    const x = c.getContext('2d')
    x.drawImage(bmp, 0, 0)
    const d = x.getImageData(0, 0, bmp.width, bmp.height).data
    const all = []
    for (let i = 0; i < d.length; i += 4) all.push(0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2])
    all.sort((a, b) => a - b)
    return { min: Math.round(all[0]), max: Math.round(all.at(-1)), median: Math.round(all[all.length >> 1]) }
  }, buf.toString('base64'))
}
/** s1-columns laid with its page 1 in runs of three inks (convert.ts inked: a run that names no fill, a CJK run in its own
 *  CJK_INK, a run of a colour of its own), the pages dimmed, the host's shape `shape`: the reader's class and the dim mark on
 *  one element (`root`: an element of the host's; `html`), the class on <body> and the mark on <html> under the harness's
 *  sheet alone (`body`), or both hosts' page (`chrome`: the package's chrome over openReader on <body>, the dim by its
 *  preferences, its appearance on <html>, its sheet). A crop (a formula of the original drawn in a translated line) read from
 *  the pixels too, dimmed and not: under the dim its ink was lost (staging, 2026-11-12: every inline formula of a translated
 *  paragraph a blank gap), the filter turning its ink light while its blend kept the darker of it and the dimmed page */
/** a crop's own ground (the median of its paper's pixels as shown) against the page's (the slot's median), the difference allowed
 *  in luma levels. A crop's paper is the page's white through the page canvas's own filter, so the two are equal: 29/29 dimmed
 *  and 255/255 undimmed in all four shapes (2026-11-12); 2 lets a paper pixel of 250..254 beside the ink through (dimmed, 29..32)
 *  and no box: a crop screened into the dimmed page read its paper 55. (Not the box's median: the page's crops are small
 *  formulas, 39x10 px, more than half their pixels ink or its edge, undimmed median 248 on 255) */
const CROP_GROUND = 2
for (const shape of ['root', 'html', 'body', 'chrome']) {
  await check(
    `dim: the overlay's text in every ink, its crops and the highlight dimmed as the page's canvas is, whatever element carries the reader's class (${shape}; staging, 2026-11-12)`,
    async () => {
      const { page, context, errors } =
        shape === 'chrome' ? await chromeLaid('s1-columns', { inks: true }) : await newPage()
      if (shape !== 'chrome') {
        await page.evaluate((shape) => {
          const o = { host: 'web', inks: true }
          if (shape !== 'root') {
            // (the host's scrollers as both hosts' chrome gives them, the reader's root the element the shape names)
            const panes = { root: shape === 'html' ? document.documentElement : document.body }
            for (const side of ['left', 'right']) {
              const el = document.createElement('div')
              el.className = `viewerContainer axt-pane ${side}`
              el.append(Object.assign(document.createElement('div'), { className: 'pdfViewer' }))
              document.body.append(el)
              panes[side] = el
            }
            o.panes = panes
          }
          return window.__h.reader('s1-columns', o)
        }, shape)
        await readerLaid(page)
      }
      const dim = (on) =>
        shape === 'chrome'
          ? page.evaluate((on) => window.__c.controller.setPrefs({ theme: 'dark', dim: on }), on)
          : page.evaluate(
              ([shape, on]) =>
                (shape === 'root' ? window.__h.readers[0].root : document.documentElement).toggleAttribute(
                  'data-axt-dim',
                  on,
                ),
              [shape, on],
            )
      await dim(true)
      const P1 = '.axt-slot[data-page-number="1"]'
      await waitFor(
        page,
        (P1) =>
          !!document.querySelector(`${P1} .axt-over > svg tspan[fill="#c00000"]`) &&
          !!document.querySelector(`${P1} .axt-over > canvas.axt-crops`) &&
          !!document.querySelector('[data-axt-dim]'),
        P1,
      )
      // (the member of three inks in the right's view, the left following; a unit lit under the pointer, so that the highlight's
      // layers are there, then the pointer away)
      await page.evaluate((P1) => {
        document.querySelector(`${P1} .axt-over > svg tspan[fill="#141414"]`).scrollIntoView({ block: 'center' })
      }, P1)
      await page.waitForTimeout(400)
      const at = await page.evaluate((P1) => {
        const r = document.querySelector(`${P1} .axt-over > svg tspan[fill="#141414"]`).getBoundingClientRect()
        return [r.left + Math.min(r.width / 2, 20), r.top + r.height / 2]
      }, P1)
      await page.mouse.move(at[0], at[1])
      await page.waitForTimeout(200)
      const seen = await page.evaluate((P1) => {
        const slot = document.querySelector(P1)
        const f = (el) => (el ? getComputedStyle(el).filter : null)
        const canvas = [...document.querySelectorAll('.pdfViewer .page .canvasWrapper > canvas')].find(
          (c) => !c.closest('.axt-slot'),
        )
        // (the rules of the page's sheets that set `prop` on `el`: whose rule dims what)
        const rulesOf = (el, prop) => {
          const out = []
          const walk = (rules) => {
            for (const r of rules) {
              if (r.cssRules && !r.selectorText) walk(r.cssRules)
              else if (r.selectorText && r.style?.getPropertyValue(prop) && el?.matches(r.selectorText))
                out.push(r.selectorText)
            }
          }
          for (const sh of document.styleSheets) {
            try {
              walk(sh.cssRules)
            } catch {}
          }
          return out.filter((x) => /dim/.test(x))
        }
        const crops = slot.querySelector('.axt-over > canvas.axt-crops')
        return {
          by: {
            canvas: rulesOf(canvas, 'filter'),
            svg: rulesOf(slot.querySelector('.axt-over > svg'), 'filter'),
            crops: rulesOf(crops, 'filter'),
            blend: rulesOf(document.querySelector('.axt-hl-layer'), 'mix-blend-mode'),
          },
          reader: document.querySelector('.axt-reader')?.tagName.toLowerCase() ?? null,
          marked: document.querySelector('[data-axt-dim]')?.tagName.toLowerCase() ?? null,
          canvas: f(canvas),
          svg: f(slot.querySelector('.axt-over > svg')),
          crops: f(slot.querySelector('.axt-over > canvas.axt-crops')),
          blends: [...document.querySelectorAll('.axt-hl-layer')].map((l) => getComputedStyle(l).mixBlendMode),
          // (what the dim gives the link rings, the skeleton and the translating marks: custom properties, read where they apply)
          vars: Object.fromEntries(
            [
              ['ring', slot.querySelector('.axt-link'), '--axt-ring'],
              ['halo', slot.querySelector('.axt-link'), '--axt-ring-halo'],
              ['sk', slot, '--axt-sk'],
              ['skPaper', slot, '--axt-sk-paper'],
              ['trLight', slot, '--axt-tr-light'],
              ['trStill', slot, '--axt-tr-still'],
            ].map(([k, el, n]) => [k, el ? getComputedStyle(el).getPropertyValue(n).trim() : null]),
          ),
        }
      }, P1)
      // (the chrome's capsule, a toast in it: the chrome's tokens under the dark theme, the page's ground beside it)
      if (shape === 'chrome') {
        await page.evaluate(() => window.__c.controller.toast({ words: 'The translation did not load', ms: 8000 }))
        await page.waitForTimeout(400)
        seen.capsule = await page.evaluate(() => {
          const c = document.querySelector('.capsule')
          return c ? [getComputedStyle(c).backgroundColor, getComputedStyle(c).color] : null
        })
      }
      await page.mouse.move(3, 3)
      await page.waitForTimeout(300)
      // (the pixels: each ink's run against the page's ground, the slot's median; the crops out of sight, so that a run's box
      // holds its own ink alone)
      const boxes = await page.evaluate((P1) => {
        for (const c of document.querySelectorAll(`${P1} .axt-over > canvas.axt-crops`)) c.style.visibility = 'hidden'
        const svg = document.querySelector(`${P1} .axt-over > svg`)
        const g = svg.querySelector('tspan[fill="#141414"]').closest('g')
        // (a run's box within its page's)
        const page = document.querySelector(P1).getBoundingClientRect()
        const box = (spans) => {
          const rs = [...spans].map((x) => x.getBoundingClientRect()).filter((r) => r.width > 0)
          const x0 = Math.max(page.left, Math.min(...rs.map((r) => r.left))),
            y0 = Math.max(page.top, Math.min(...rs.map((r) => r.top))),
            x1 = Math.min(page.right, Math.max(...rs.map((r) => r.right))),
            y1 = Math.min(page.bottom, Math.max(...rs.map((r) => r.bottom)))
          return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 }
        }
        const first = [...g.querySelectorAll('text')].find((t) => t.querySelector('tspan:not([fill])'))
        const s = document.querySelector(P1).getBoundingClientRect()
        const y0 = Math.max(s.top, 0),
          y1 = Math.min(s.bottom, innerHeight)
        return {
          latin: box(first.querySelectorAll('tspan:not([fill])')),
          cjk: box(g.querySelectorAll('tspan[fill="#141414"]')),
          coloured: box(g.querySelectorAll('tspan[fill="#c00000"]')),
          ground: { x: s.left, y: y0, width: s.width, height: y1 - y0 },
        }
      }, P1)
      const luma = {}
      for (const [k, clip] of Object.entries(boxes))
        luma[k] = await lumaIn(page, clip, process.env.AXT_SHOTS ? join(HERE, '.shots', `dim-${shape}-${k}.png`) : null)
      const ground = luma.ground.median
      // (a crop's pixels, dimmed and not: the crops shown and the overlay's text out of sight, so that a crop's box holds its own
      // ink over the page view alone; the crop the opaque region of the crops' canvas with the most ink (a crop, or crops that
      // touch), read from the canvas itself and brought to the middle of its pane)
      const crop = await page.evaluate((P1) => {
        const slot = document.querySelector(P1)
        for (const c of slot.querySelectorAll('.axt-over > canvas.axt-crops')) c.style.visibility = ''
        slot.querySelector('.axt-over > svg').style.visibility = 'hidden'
        const c = slot.querySelector('.axt-over > canvas.axt-crops')
        const w = c.width,
          h = c.height
        const d = c.getContext('2d').getImageData(0, 0, w, h).data
        const luma = (p) => 0.2126 * d[p * 4] + 0.7152 * d[p * 4 + 1] + 0.0722 * d[p * 4 + 2]
        const seen = new Uint8Array(w * h)
        let best = null
        for (let s = 0; s < w * h; s++) {
          if (seen[s] || d[s * 4 + 3] === 0) continue
          let x0 = w,
            y0 = h,
            x1 = 0,
            y1 = 0,
            ink = 0
          const todo = [s]
          seen[s] = 1
          while (todo.length) {
            const p = todo.pop(),
              x = p % w,
              y = (p - x) / w
            x0 = Math.min(x0, x)
            y0 = Math.min(y0, y)
            x1 = Math.max(x1, x + 1)
            y1 = Math.max(y1, y + 1)
            if (d[p * 4 + 3] >= 128 && luma(p) < 128) ink++
            for (const q of [x > 0 ? p - 1 : -1, x < w - 1 ? p + 1 : -1, y > 0 ? p - w : -1, y < h - 1 ? p + w : -1])
              if (q >= 0 && !seen[q] && d[q * 4 + 3] > 0) {
                seen[q] = 1
                todo.push(q)
              }
          }
          if (!best || ink > best.ink) best = { px: [x0, y0, x1, y1], ink }
        }
        if (!best) return null
        // (the crop's own ground: its pixels of paper whose every neighbour is paper too, or outside the crop, so that a pixel of
        // the shot a device pixel off still reads the crop's ground or the page's, never its ink)
        const paperAt = (x, y) => {
          if (x < 0 || y < 0 || x >= w || y >= h) return true
          const p = y * w + x
          return d[p * 4 + 3] === 0 || luma(p) >= 250
        }
        const paper = []
        for (let y = best.px[1]; y < best.px[3]; y++)
          for (let x = best.px[0]; x < best.px[2]; x++) {
            if (d[(y * w + x) * 4 + 3] < 255) continue
            let all = true
            for (let dy = -1; dy <= 1 && all; dy++)
              for (let dx = -1; dx <= 1 && all; dx++) all = paperAt(x + dx, y + dy)
            if (all) paper.push(y * w + x)
          }
        const r = c.getBoundingClientRect()
        let el = slot.parentElement
        while (el && !(el.scrollHeight > el.clientHeight && /auto|scroll/.test(getComputedStyle(el).overflowY)))
          el = el.parentElement
        const s0 = el.getBoundingClientRect()
        el.scrollTop += r.top + ((best.px[1] + best.px[3]) / 2) * (r.height / h) - (s0.top + s0.height / 2)
        return { ...best, paper }
      }, P1)
      assert(crop && crop.ink > 0 && crop.paper.length > 0, `no crop of ink on page 1: ${JSON.stringify(crop)}`)
      await page.waitForTimeout(400)
      /** the crop as shown (its darkest and lightest pixels, and the median of its own ground's: the pixels `crop.paper`) and the
       *  page's ground (the median of the slot's part in view) */
      const cropShown = async (tag) => {
        const b = await page.evaluate(
          ([P1, px]) => {
            const slot = document.querySelector(P1)
            const c = slot.querySelector('.axt-over > canvas.axt-crops')
            const r = c.getBoundingClientRect(),
              s = slot.getBoundingClientRect()
            const k = r.width / c.width
            const x0 = Math.round(Math.max(s.left, r.left + px[0] * k)),
              y0 = Math.round(Math.max(s.top, 0, r.top + px[1] * k)),
              x1 = Math.round(Math.min(s.right, r.left + px[2] * k)),
              y1 = Math.round(Math.min(s.bottom, innerHeight, r.top + px[3] * k))
            const g0 = Math.max(s.top, 0),
              g1 = Math.min(s.bottom, innerHeight)
            return {
              crop: { x: x0, y: y0, width: x1 - x0, height: y1 - y0 },
              // (the canvas's pixel at the shot's top-left corner, and its pixels a CSS px)
              at: [(x0 - r.left) / k, (y0 - r.top) / k, k, c.width],
              ground: { x: s.left, y: g0, width: s.width, height: g1 - g0 },
              blend: getComputedStyle(c).mixBlendMode,
            }
          },
          [P1, crop.px],
        )
        const path = (k) => (process.env.AXT_SHOTS ? join(HERE, '.shots', `dim-${shape}-${tag}-${k}.png`) : null)
        const buf = await page.screenshot({ clip: b.crop, ...(path('crop') ? { path: path('crop') } : {}) })
        const shown = await page.evaluate(
          async ([b64, at, paper]) => {
            const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))
            const bmp = await createImageBitmap(new Blob([bytes], { type: 'image/png' }))
            const c = new OffscreenCanvas(bmp.width, bmp.height)
            const x = c.getContext('2d')
            x.drawImage(bmp, 0, 0)
            const d = x.getImageData(0, 0, bmp.width, bmp.height).data
            const [ox, oy, k, cw] = at
            const ground = new Set(paper)
            const all = [],
              own = []
            for (let j = 0; j < bmp.height; j++)
              for (let i = 0; i < bmp.width; i++) {
                const p = (j * bmp.width + i) * 4
                const l = 0.2126 * d[p] + 0.7152 * d[p + 1] + 0.0722 * d[p + 2]
                all.push(l)
                if (ground.has(Math.floor(oy + (j + 0.5) / k) * cw + Math.floor(ox + (i + 0.5) / k))) own.push(l)
              }
            const med = (v) => Math.round([...v].sort((a, b) => a - b)[v.length >> 1])
            return {
              min: Math.round(Math.min(...all)),
              max: Math.round(Math.max(...all)),
              paper: own.length ? med(own) : null,
              paperN: own.length,
            }
          },
          [buf.toString('base64'), b.at, crop.paper],
        )
        return { ...shown, ground: (await lumaIn(page, b.ground, path('ground'))).median, blend: b.blend, box: b.crop }
      }
      const crops = { dimmed: await cropShown('crop-dimmed') }
      // (and undimmed: the overlay drawn as it is; the crop as it is, the appearance's change let settle)
      await dim(false)
      await waitFor(page, () => !document.querySelector('[data-axt-dim]'))
      await page.waitForTimeout(600)
      crops.light = await cropShown('crop-light')
      const undimmed = await page.evaluate(
        (P1) => getComputedStyle(document.querySelector(`${P1} .axt-over > svg`)).filter,
        P1,
      )
      await context.close()
      assert(!errors.length, errors.join('; '))
      const runs = Object.fromEntries(['latin', 'cjk', 'coloured'].map((k) => [k, luma[k].max]))
      const detail = { ...seen, ground, runs, crop: { ink: crop.ink, px: crop.px, ...crops }, undimmed }
      assert(seen.canvas && seen.canvas !== 'none', `the host's canvas undimmed: ${JSON.stringify(detail)}`)
      assert(
        seen.svg === seen.canvas && seen.crops === seen.canvas,
        `the overlay's filters against the canvas's: ${JSON.stringify(detail)}`,
      )
      assert(
        seen.blends.length > 0 && seen.blends.every((b) => b === 'screen'),
        `the highlight's blend: ${JSON.stringify(detail)}`,
      )
      assert(
        seen.vars.ring === 'oklch(0.935 0.005 255)' &&
          seen.vars.skPaper === 'rgb(29 29 29)' &&
          seen.vars.trLight.includes('80%'),
        `the rings', the skeleton's and the translating marks' dim values: ${JSON.stringify(detail)}`,
      )
      for (const [k, v] of Object.entries(runs))
        assert(
          v >= ground + 60,
          `the ${k} run's lightest pixel ${v} against the ground's ${ground}: ${JSON.stringify(detail)}`,
        )
      // (a crop's ink shown on the page, dimmed as the runs' ink is and undimmed, and its own ground no box on it)
      const { dimmed: cd, light: cl } = crops
      assert(
        cd.max >= cd.ground + 60,
        `dimmed, the crop's lightest pixel ${cd.max} against the ground's ${cd.ground}: ${JSON.stringify(detail)}`,
      )
      assert(
        cl.min <= cl.ground - 60,
        `undimmed, the crop's darkest pixel ${cl.min} against the ground's ${cl.ground}: ${JSON.stringify(detail)}`,
      )
      for (const [k, x] of Object.entries(crops))
        assert(
          x.paperN > 0 && Math.abs(x.paper - x.ground) <= CROP_GROUND,
          `${k}, the crop's own ground ${x.paper} (${x.paperN} px) against the page's ${x.ground}: ${JSON.stringify(detail)}`,
        )
      assert(undimmed === 'none', `undimmed, the overlay's filter: ${undimmed}`)
      return detail
    },
  )
}
await check(
  "highlight: the band chosen in the reading options paints the highlight, its colour at its strength, on both panes, on a page light, dark and dimmed (the feature list's E2: the choice was stored and the band stayed green)",
  async () => {
    const { page, context, errors } = await chromeLaid('s1-columns')
    const P1 = '.pane[data-side="right"] .axt-slot[data-page-number="1"]'
    await waitFor(page, (P1) => !!document.querySelector(`${P1} .axt-over > svg tspan`), P1)
    /** a unit lit under the pointer (away first, so that it lights anew), each lit band's paint on both panes, and what the band
     *  `want` paints as the sheet mixes it (a probe of the same colour-mix, read the same way) */
    const lit = async (want) => {
      await page.mouse.move(3, 3)
      await page.waitForTimeout(250)
      const at = await page.evaluate((P1) => {
        const t = [...document.querySelectorAll(`${P1} .axt-over > svg tspan`)].find(
          (x) => (x.textContent ?? '').trim().length > 3,
        )
        t.scrollIntoView({ block: 'center' })
        const r = t.getBoundingClientRect()
        return [r.left + r.width / 2, r.top + r.height / 2]
      }, P1)
      await page.waitForTimeout(300)
      await page.mouse.move(at[0], at[1])
      await waitFor(
        page,
        () => document.querySelectorAll('.pane[data-side="left"] .axt-hl, .pane[data-side="right"] .axt-hl').length > 1,
        null,
        5000,
      )
      return page.evaluate((want) => {
        const paintOf = (el) =>
          el.classList.contains('axt-hl-shape')
            ? getComputedStyle(el.querySelector('path')).fill
            : getComputedStyle(el).backgroundColor
        const probe = document.createElement('div')
        probe.style.background = `color-mix(in oklab, ${want.colour} ${want.mix}, transparent)`
        document.body.append(probe)
        const wanted = getComputedStyle(probe).backgroundColor
        probe.remove()
        const sides = Object.fromEntries(
          ['left', 'right'].map((s) => [
            s,
            [...document.querySelectorAll(`.pane[data-side="${s}"] .axt-hl`)].map(paintOf),
          ]),
        )
        return { wanted, sides, dim: document.documentElement.hasAttribute('data-axt-dim') }
      }, want)
    }
    const GREEN = { colour: '#cdeccd', mix: '22%' },
      SAND = { colour: 'oklch(0.85 0.12 85)', mix: '30%' }
    const steps = { light: await lit(GREEN) }
    await page.evaluate(() => window.__c.controller.setPrefs({ highlight: { band: 'sand' } }))
    steps.chosen = await lit(SAND)
    await page.evaluate(() => window.__c.controller.setPrefs({ theme: 'dark', dim: false }))
    steps.dark = await lit(SAND)
    await page.evaluate(() => window.__c.controller.setPrefs({ theme: 'dark', dim: true }))
    steps.dimmed = await lit(SAND)
    await context.close()
    assert(!errors.length, errors.join('; '))
    for (const [k, s] of Object.entries(steps))
      for (const side of ['left', 'right'])
        assert(
          s.sides[side].length > 0 && s.sides[side].every((p) => p === s.wanted),
          `${k}, the ${side} pane's bands: ${JSON.stringify(s)}`,
        )
    assert(steps.light.wanted !== steps.chosen.wanted && !steps.dark.dim && steps.dimmed.dim, JSON.stringify(steps))
    return Object.fromEntries(Object.entries(steps).map(([k, s]) => [k, s.wanted]))
  },
)
await check(
  "chrome: a host's own controls in their places, each working: its way home first in the lead, its short link right after the title, its interface language the reading options' last row (L11 gap 2)",
  async () => {
    const { page, context, errors } = await chromeLaid('s1-columns', { slots: true })
    const en = await page.evaluate(() => window.__c.words('en'))
    const zh = await page.evaluate(() => window.__c.words('zh-CN'))
    const lead = await page.evaluate(() => {
      const el = document.querySelector('[data-zone="lead"]')
      const home = el.querySelector('[data-host="home"]').getBoundingClientRect()
      return {
        // (a control's tooltip, its next sibling, left out)
        children: [...el.children]
          .map((x) => x.dataset.host ?? (x.matches('.paper-title') ? 'title' : x.getAttribute('aria-label')))
          .filter((x) => x !== null),
        short: !!el.querySelector(':scope > .paper-title + [data-host="short"]'),
        home: [home.left + home.width / 2, home.top + home.height / 2],
      }
    })
    await page.mouse.click(lead.home[0], lead.home[1])
    await page.locator(`button[aria-label="${en.options}"]`).click()
    const last = await page.evaluate(
      () =>
        document.getElementById('pop-options')?.lastElementChild?.querySelector('[data-host]')?.dataset.host ?? null,
    )
    await page.locator('[data-host="ui"]').click()
    await waitFor(page, (w) => !!document.querySelector(`button[aria-label="${w}"]`), zh.options).catch(() => {})
    const after = await page.evaluate((w) => {
      const pop = document.getElementById('pop-options')
      return {
        bar: !!document.querySelector(`button[aria-label="${w.options}"]`),
        dim: [...(pop?.querySelectorAll('[role="switch"]') ?? [])]
          .map((x) => x.getAttribute('aria-label'))
          .includes(w.dim),
        clicked: window.__c.clicked,
        writes: window.__c.writes,
      }
    }, zh)
    await context.close()
    assert(!errors.length, errors.join('; '))
    assert(
      JSON.stringify(lead.children) === JSON.stringify(['home', en.contents, 'title', 'short']) && lead.short,
      `the lead ${JSON.stringify(lead)}`,
    )
    assert(last === 'ui', `the reading options' last row ${last}`)
    assert(after.bar && after.dim, `the chrome after the pick: ${JSON.stringify(after)}`)
    assert(JSON.stringify(after.clicked) === JSON.stringify(['home', 'ui:zh-CN']), `clicked ${after.clicked}`)
    assert(
      after.writes.some((w) => w.ui === 'zh-CN'),
      `the reader wrote ${JSON.stringify(after.writes)}`,
    )
    return { lead: lead.children, last, clicked: after.clicked }
  },
)
await check(
  "chrome: a host's toast in the capsule's place, in its words and sign, for its time; the word it replaced back after it (L11 gap 6, difference 8)",
  async () => {
    const { page, context, errors } = await chromeLaid('s1-columns', { slots: true })
    const capsule = () =>
      page.evaluate(() => {
        const el = document.querySelector('.capsule:not([data-out])')
        return el
          ? {
              kind: el.getAttribute('data-kind'),
              said: el.querySelector('.sr-only')?.textContent ?? '',
              sign: el.querySelector('svg path')?.getAttribute('d') ?? null,
            }
          : null
      })
    // (the host's word for a crash with something on screen, as the website's page says it: 8 s)
    await page.evaluate(() => window.__c.controller.toast({ words: 'The translation did not load', ms: 8000 }))
    const lost = await capsule()
    await page.locator('[data-host="share"]').click()
    const copied = await capsule()
    await page.waitForTimeout(3300)
    const back = await capsule()
    await context.close()
    assert(!errors.length, errors.join('; '))
    assert(
      lost?.kind === 'toast' && lost.said === 'The translation did not load',
      `the crash's word ${JSON.stringify(lost)}`,
    )
    assert(
      copied?.kind === 'toast' && copied.said === 'Link copied' && copied.sign === 'M20 6 9 17l-5-5',
      `the share's word ${JSON.stringify(copied)}`,
    )
    assert(back?.said === 'The translation did not load', `after the share's word ${JSON.stringify(back)}`)
    return { lost: lost.said, copied: copied.said, back: back.said }
  },
)
await check(
  "chrome: a host's words for the capsule's states: a paper being made said as the translation it waits for, the first time, with the spinner; the catalogue's look (the progress line alone) where it gives none (L11 differences 1, 2; the coordinator's decision 1, 2026-11-11)",
  async () => {
    const seg = indexOf['s2-splits'].seg
    const seen = async (words) => {
      modes[seg] = { kind: 'not-opened', prepareMs: 2500 }
      try {
        const { page, context, errors } = await newPage({ path: 'chrome.html' })
        await page.evaluate((w) => window.__c.open('s2-splits', { words: w }), words)
        await waitFor(page, () => window.__c.reader?.state().layer.s === 'preparing', null, 20_000)
        // (past the 400 ms a run's wait lasts before its capsule enters)
        await page.waitForTimeout(700)
        const during = await page.evaluate(() => {
          const el = document.querySelector('.capsule:not([data-out])')
          return el
            ? {
                kind: el.getAttribute('data-kind'),
                said: el.querySelector('.sr-only')?.textContent,
                spinner: !!el.querySelector('svg.spin'),
              }
            : null
        })
        const line = await page.evaluate(
          () => document.querySelector('.progress-line')?.hasAttribute('data-on') ?? null,
        )
        await waitFor(page, () => (window.__c.reader?.probe().laidPages ?? 0) > 0, null, 25_000)
        await page.waitForTimeout(400)
        const after = await page.evaluate(
          () => document.querySelector('.capsule:not([data-out])')?.getAttribute('data-kind') ?? null,
        )
        await context.close()
        return { during, line, after, errors: errors.filter((e) => !/status of 404/.test(e)) }
      } finally {
        delete modes[seg]
      }
    }
    const host = await seen(true)
    const none = await seen(false)
    assert(!host.errors.length && !none.errors.length, [...host.errors, ...none.errors].join('; '))
    assert(
      host.during?.kind === 'progress' && host.during.said === 'Translating, the first time' && host.during.spinner,
      `the host's words while the paper is made: ${JSON.stringify(host.during)}`,
    )
    assert(host.after !== 'progress', `a capsule of the run after it: ${host.after}`)
    assert(none.during === null && none.line === true, `no words given: ${JSON.stringify(none)}`)
    return { host: host.during.said, none: { capsule: none.during, line: none.line } }
  },
)
await check(
  'chrome: one pane alone where the display says so, the reader opened on <body> (its marks on its root, none on <html>): the original alone, the translation alone, swapped, a narrow window the translation alone; the pane out of the display laid out still (PDF.js scrolls it), no page error (L11 third round, gaps 1 and 2)',
  async () => {
    const { page, context, errors } = await chromeLaid('s1-columns')
    const look = () =>
      page.evaluate(
        () =>
          new Promise((done) =>
            requestAnimationFrame(() =>
              requestAnimationFrame(() => {
                const doc = document.querySelector('main.doc').getBoundingClientRect()
                const pane = (side) => {
                  const el = document.querySelector(`.pane[data-side="${side}"]`)
                  const r = el.getBoundingClientRect()
                  const cs = getComputedStyle(el)
                  return {
                    x: Math.round(r.left - doc.left),
                    w: Math.round(r.width),
                    shown: r.width > 0 && cs.visibility === 'visible' && cs.display !== 'none',
                    // (a page of PDF.js's viewer placed: what its scrolls need)
                    placed: !!el.querySelector('.pdfViewer .page')?.offsetParent,
                  }
                }
                done({
                  doc: Math.round(doc.width),
                  html: document.documentElement.getAttribute('data-axt-pdf-mode'),
                  root: document.body.getAttribute('data-axt-pdf-mode'),
                  left: pane('left'),
                  right: pane('right'),
                })
              }),
            ),
          ),
      )
    const shown = (display) =>
      waitFor(page, (d) => document.body.getAttribute('data-axt-pdf-mode') === d, display).then(look, () => {
        throw new Error(`never shown: ${display}`)
      })
    const both = await look()
    await page.evaluate(() => window.__c.controller.setDisplay('original'))
    const original = await shown('original')
    await page.evaluate(() => window.__c.controller.setDisplay('translation'))
    const translation = await shown('translation')
    // (the reader scrolls both of its panes to a page: the one out of the display too)
    await page.evaluate(() => window.__c.controller.goToPage('right', 2))
    await page.waitForTimeout(400)
    await page.evaluate(() => window.__c.controller.setDisplay('bilingual'))
    await shown('bilingual')
    await page.evaluate(() => window.__c.controller.setPrefs({ swapped: true }))
    await waitFor(page, () => document.body.hasAttribute('data-axt-swapped')).catch(() => {
      throw new Error('never swapped')
    })
    const swapped = await look()
    await page.evaluate(() => window.__c.controller.setPrefs({ swapped: false }))
    await page.setViewportSize({ width: 700, height: 900 })
    await waitFor(page, () => document.body.hasAttribute('data-axt-narrow')).catch(() => {
      throw new Error('never narrow')
    })
    const narrow = await look()
    await page.evaluate(() => window.__c.controller.goToPage('right', 3))
    await page.waitForTimeout(400)
    await context.close()
    assert(!errors.length, errors.join('; '))
    const half = (p, at, doc) => p.shown && Math.abs(p.w - (doc - 8) / 2) <= 1 && Math.abs(p.x - at) <= 1
    const whole = (p, doc) => p.shown && Math.abs(p.w - doc) <= 1 && p.x === 0
    assert(
      both.html === null &&
        both.root === 'bilingual' &&
        half(both.left, 0, both.doc) &&
        half(both.right, both.doc / 2 + 4, both.doc),
      `side by side: ${JSON.stringify(both)}`,
    )
    assert(whole(original.left, original.doc) && !original.right.shown, `the original: ${JSON.stringify(original)}`)
    assert(
      whole(translation.right, translation.doc) &&
        !translation.left.shown &&
        translation.left.w === 0 &&
        translation.left.placed,
      `the translation: ${JSON.stringify(translation)}`,
    )
    assert(swapped.right.x === 0 && swapped.left.x > swapped.right.x, `swapped: ${JSON.stringify(swapped)}`)
    assert(
      whole(narrow.right, narrow.doc) && !narrow.left.shown && narrow.left.placed,
      `a narrow window: ${JSON.stringify(narrow)}`,
    )
    return { original: original.left.w, translation: translation.right.w, narrow: narrow.right.w }
  },
)
/** a host's sheet that takes a pane out of the display at no width, laid out still (as the package takes its left pane out:
 *  styles.ts, chrome/reader.css), read off the display's marks that the host mirrors onto <html> in a mutation observer's
 *  callback. The right's slots stay near and in view through it, so no observer tells them anything (lane switch-blank's record) */
const ZERO_WIDTH_PANES = `:root[data-axt-pdf-mode="original"] .pane[data-side="right"],
:root[data-axt-pdf-mode="translation"] .pane[data-side="left"],
:root[data-axt-pdf-mode="bilingual"][data-axt-narrow] .pane[data-side="left"] {
  display: block; position: absolute; inset-block: 0; inset-inline-start: 0; inline-size: 0; visibility: hidden;
}`
/** each page of a pane as shown: the right's slots near its view (one pane's height above or below, what the stack draws),
 *  the left's pages in its view, each with whether its page view is drawn (PDF.js's data-loaded and a canvas in its wrapper);
 *  and every page view the right put in place undrawn since the page was opened */
const panesShown = (page) =>
  page.evaluate(() => {
    const drawn = (v) => !!v?.hasAttribute('data-loaded') && !!v.querySelector('.canvasWrapper > canvas')
    const near = (side, el, k) => {
      const box = document.getElementById(side).getBoundingClientRect()
      const r = el.getBoundingClientRect()
      return box.width > 0 && r.bottom > box.top - k * box.height && r.top < box.bottom + k * box.height
    }
    return {
      right: [...document.querySelectorAll('#right .page.axt-slot')]
        .filter((s) => near('right', s, 1))
        .map((s) => ({
          n: Number(s.dataset.pageNumber),
          drawn: drawn(s.querySelector(':scope > .axt-slot-view > .page')),
          over: !!s.querySelector('.axt-over'),
        })),
      left: [...document.querySelectorAll('#left .pdfViewer > .page')]
        .filter((p) => near('left', p, 0))
        .map((p) => ({ n: Number(p.dataset.pageNumber), drawn: drawn(p) })),
      undrawnPut: window.__undrawnPut,
    }
  })
for (const path of ['original', 'original, swapped', 'translation']) {
  await check(
    `chrome: ${path === 'translation' ? 'the translation' : 'the original'} alone, then side by side${path.endsWith('swapped') ? ' swapped' : ''}, nothing else done, under a host's sheet that takes a pane out at no width: every slot near the right's view and every page in the left's drawn within a page's drawing, and no page view put in place undrawn (a scale's reset while a page draws; staging, 2026-11-14)`,
    async () => {
      const { page, context, errors } = await newPage({
        path: 'chrome.html',
        viewport: { width: 1512, height: 862 },
        dpr: 2,
      })
      await page.evaluate((css) => {
        const style = document.createElement('style')
        style.textContent = css
        document.head.append(style)
        const marks = ['data-axt-pdf-mode', 'data-axt-narrow', 'data-axt-swapped']
        const copy = () => {
          for (const a of marks) {
            const v = document.body.getAttribute(a)
            if (v === null) document.documentElement.removeAttribute(a)
            else if (document.documentElement.getAttribute(a) !== v) document.documentElement.setAttribute(a, v)
          }
        }
        copy()
        new MutationObserver(copy).observe(document.body, { attributes: true, attributeFilter: marks })
        // (a page view the stack puts in place is drawn then: read in the swap's own microtask checkpoint)
        window.__undrawnPut = []
        new MutationObserver((records) => {
          for (const r of records)
            for (const node of r.addedNodes) {
              const v = node.classList?.contains('axt-slot-view') ? node.querySelector(':scope > .page') : null
              if (v && !(v.hasAttribute('data-loaded') && v.querySelector('.canvasWrapper > canvas')))
                window.__undrawnPut.push(Number(r.target.dataset?.pageNumber ?? 0))
            }
        }).observe(document.body, { childList: true, subtree: true })
      }, ZERO_WIDTH_PANES)
      await page.evaluate(() => window.__c.open('s1-columns', {}))
      await waitFor(page, () => (window.__c.reader?.probe().laidPages ?? 0) > 0, null, 25_000)
      // (page 1 laid and drawn on the right: the view the owner switched from)
      await waitFor(
        page,
        () => {
          const s = document.querySelector('#right .page.axt-slot[data-page-number="1"]')
          const v = s?.querySelector(':scope > .axt-slot-view > .page')
          return (
            !!s?.querySelector('.axt-over') &&
            !!v?.hasAttribute('data-loaded') &&
            !!v.querySelector('.canvasWrapper > canvas')
          )
        },
        null,
        20_000,
      )
      if (path.endsWith('swapped')) {
        await page.evaluate(() => window.__c.controller.setPrefs({ swapped: true }))
        await waitFor(page, () => document.body.hasAttribute('data-axt-swapped'))
      }
      const alone = path === 'translation' ? 'translation' : 'original'
      const rounds = []
      // (the switch is a race of the relayout's scale with a page's drawing: three rounds, as the owner repeated it)
      for (let i = 0; i < 3; i++) {
        await page.evaluate((d) => window.__c.controller.setDisplay(d), alone)
        await waitFor(page, (d) => document.body.getAttribute('data-axt-pdf-mode') === d, alone)
        await page.waitForTimeout(2000)
        await page.evaluate(() => window.__c.controller.setDisplay('bilingual'))
        await waitFor(page, () => document.body.getAttribute('data-axt-pdf-mode') === 'bilingual')
        // (within a page's drawing: the 4.3 s the coordinator read staging at; drawn here in well under one)
        const ok = await waitFor(
          page,
          () => {
            const drawn = (v) => !!v?.hasAttribute('data-loaded') && !!v.querySelector('.canvasWrapper > canvas')
            const near = (side, el, k) => {
              const box = document.getElementById(side).getBoundingClientRect()
              const r = el.getBoundingClientRect()
              return box.width > 0 && r.bottom > box.top - k * box.height && r.top < box.bottom + k * box.height
            }
            const right = [...document.querySelectorAll('#right .page.axt-slot')].filter((s) => near('right', s, 1))
            const left = [...document.querySelectorAll('#left .pdfViewer > .page')].filter((p) => near('left', p, 0))
            return (
              right.length > 0 &&
              left.length > 0 &&
              right.every((s) => drawn(s.querySelector(':scope > .axt-slot-view > .page'))) &&
              left.every((p) => drawn(p))
            )
          },
          null,
          4300,
        ).then(
          () => true,
          () => false,
        )
        const seen = await panesShown(page)
        rounds.push({ ok, ...seen })
        if (!ok) break
      }
      await context.close()
      assert(!errors.length, errors.join('; '))
      const last = rounds.at(-1)
      assert(
        rounds.every((r) => r.ok),
        `undrawn 4.3 s after side by side, round ${rounds.length}: ${JSON.stringify(last)}`,
      )
      assert(!last.undrawnPut.length, `page views put in place undrawn, slots ${JSON.stringify(last.undrawnPut)}`)
      return { rounds: rounds.length, right: last.right.map((x) => x.n), left: last.left.map((x) => x.n) }
    },
  )
}
await check(
  "chrome: the narrow window by the host's rule: the extension's keeps side by side chosen and says so; the website's shows the translation chosen, side by side greyed, and says so only once narrowed while reading (L11 difference 7)",
  async () => {
    const look = (page) =>
      page.evaluate(() => {
        const w = window.__c.words('en')
        const radio = (name) => document.querySelector(`.seg.display [role="radio"][aria-label="${name}"]`)
        return {
          bilingual: [
            radio(w.bilingual)?.getAttribute('aria-checked'),
            radio(w.bilingual)?.getAttribute('aria-disabled'),
          ],
          translation: radio(w.translation)?.getAttribute('aria-checked'),
          narrow: !!document.querySelector('.capsule[data-kind="narrow"]:not([data-out])'),
          right: !!window.__c.reader?.state().view.narrow,
        }
      })
    const out = {}
    for (const rule of ['told', 'shown']) {
      const { page, context, errors } = await chromeLaid('s1-columns', rule === 'told' ? {} : { narrow: rule }, {
        viewport: { width: 700, height: 900 },
      })
      await page.waitForTimeout(300)
      const opened = await look(page)
      await page.setViewportSize({ width: 1400, height: 900 })
      await page.waitForTimeout(600)
      await page.setViewportSize({ width: 700, height: 900 })
      await page.waitForTimeout(600)
      const narrowed = await look(page)
      await context.close()
      assert(!errors.length, errors.join('; '))
      out[rule] = { opened, narrowed }
    }
    const { told, shown } = out
    assert(
      told.opened.right && told.opened.bilingual[0] === 'true' && told.opened.narrow,
      `the extension's, opened narrow: ${JSON.stringify(told.opened)}`,
    )
    assert(
      shown.opened.right &&
        shown.opened.translation === 'true' &&
        shown.opened.bilingual[1] === 'true' &&
        !shown.opened.narrow,
      `the website's, opened narrow: ${JSON.stringify(shown.opened)}`,
    )
    assert(
      shown.narrowed.translation === 'true' && shown.narrowed.narrow,
      `the website's, narrowed while reading: ${JSON.stringify(shown.narrowed)}`,
    )
    return out
  },
)
await check(
  "chrome: a refusal for now, by the website's words: the display chosen stands and the switch is whole; a page with nothing to read is told the time, by the clock, nothing to press; the extension's its own words, with no retry either, the session asking again by itself at our server's time (PDF-READER §6.6, §8.1)",
  async () => {
    const seg = indexOf['s1-columns'].seg
    modes[seg] = { kind: 'refused' }
    const look = async (x) => {
      const { page, context, errors } = await newPage({ path: 'chrome.html' })
      await page.evaluate((o) => window.__c.open('s1-columns', o), x)
      await waitFor(page, () => window.__c.reader?.state().layer.s === 'refused', null, 20_000)
      const kind = x.site ? 'hint' : 'notNow'
      await waitFor(page, (k) => !!document.querySelector(`.capsule[data-kind="${k}"]:not([data-out])`), kind, 10_000)
      await page.waitForTimeout(400)
      const seen = await page.evaluate(() => {
        const w = window.__c.words('en')
        const radio = (n) => document.querySelector(`.seg.display [role="radio"][aria-label="${n}"]`)
        const button = (n) => document.querySelector(`button[aria-label="${n}"]`)
        const capsule = document.querySelector('.capsule:not([data-out])')
        const st = window.__c.reader.state()
        return {
          shown: st.view.display,
          greyed: [radio(w.bilingual), radio(w.translation), button(w.swap), button(w.sync)].map(
            (r) => r?.getAttribute('aria-disabled') ?? null,
          ),
          sign: window.__c.signOf(capsule),
          press: capsule.querySelectorAll('button, a').length,
          said: capsule.querySelector('.sr-only')?.textContent ?? null,
          due: st.layer.retryAt !== null && st.layer.retryAt > Date.now(),
        }
      })
      await context.close()
      return { seen, errors: errors.filter((e) => !/status of (404|429)/.test(e)) }
    }
    try {
      const [site, own] = [await look({ site: true }), await look({ words: true })]
      assert(!site.errors.length && !own.errors.length, [...site.errors, ...own.errors].join('; '))
      for (const { seen } of [site, own])
        assert(
          seen.due && seen.shown === 'bilingual' && seen.greyed.every((x) => x === null) && !seen.press,
          JSON.stringify({ site: site.seen, own: own.seen }),
        )
      assert(
        site.seen.sign === 'clock' && site.seen.said === 'Later, to come',
        `the website's: ${JSON.stringify(site.seen)}`,
      )
      assert(own.seen.sign === 'info', `the extension's: ${JSON.stringify(own.seen)}`)
      return { site: site.seen, own: own.seen }
    } finally {
      delete modes[seg]
    }
  },
)
await check(
  "chrome: the sync greyed until the sides can scroll together by the website's rule, whole once they can; the extension's not greyed by it (L11 second round, gap 9)",
  async () => {
    const out = {}
    for (const site of [true, false]) {
      const { page, context, errors } = await newPage({ path: 'chrome.html' })
      await page.evaluate(
        ([n, x]) => {
          window.__seen = []
          const look = () => {
            const b = document.querySelector(`button[aria-label="${window.__c.words('en').sync}"]`)
            if (!b) return
            // (side by side shown: the switch's own greying, not the display's)
            const shown = document.querySelector('.seg.display [role="radio"][aria-checked="true"]')
            if (shown?.getAttribute('aria-label') !== window.__c.words('en').bilingual) return
            const v = b.getAttribute('aria-disabled')
            if (window.__seen.at(-1) !== v) window.__seen.push(v)
          }
          new MutationObserver(look).observe(document.body, {
            subtree: true,
            childList: true,
            attributes: true,
            attributeFilter: ['aria-disabled'],
          })
          return window.__c.open(n, x)
        },
        ['s1-columns', site ? { site: true } : {}],
      )
      await waitFor(page, () => (window.__c.reader?.probe().laidPages ?? 0) > 0, null, 25_000)
      await page.waitForTimeout(300)
      const seen = await page.evaluate(() => ({
        greyed: window.__seen,
        available: [...new Set(window.__c.trail.map((r) => r.syncAvailable))],
        state: window.__c.reader.state().view.sync,
      }))
      await context.close()
      assert(!errors.length, errors.join('; '))
      out[site ? 'site' : 'own'] = seen
    }
    assert(
      out.site.greyed[0] === 'true' && out.site.greyed.at(-1) === null && out.site.state.available,
      `the website's: ${JSON.stringify(out.site)}`,
    )
    assert(
      out.own.greyed.every((v) => v === null),
      `the extension's: ${JSON.stringify(out.own)}`,
    )
    return out
  },
)
await check(
  "chrome: the original lost, by the website's words: the capsule says so, with the alert and arXiv's PDF of the version its link, no pane with a card; the extension's the translation's pane's card, with no retry while the session opens the original again by itself (PDF-READER §6.6, §8.1)",
  async () => {
    const paper = indexOf['s1-columns'].paper
    const look = async (x) => {
      const { page, context, errors } = await newPage({ path: 'chrome.html' })
      await page.evaluate((o) => window.__c.open('s1-columns', o), x)
      const at = x.site ? '.capsule[data-kind="hint"]' : '.pane .card'
      await waitFor(page, (sel) => !!document.querySelector(sel), at, 20_000)
      // (asked for again meanwhile, and lost all the same: the same words, whichever it is now)
      await page.waitForTimeout(1500)
      const seen = await page.evaluate(() => {
        const capsule = document.querySelector('.capsule:not([data-out])')
        const cards = [...document.querySelectorAll('.pane .card')]
        return {
          capsule: capsule && {
            sign: window.__c.signOf(capsule),
            said: capsule.querySelector('.sr-only')?.textContent ?? null,
            link: [...capsule.querySelectorAll('a')].map((a) => [a.getAttribute('href'), a.textContent]).flat(),
            buttons: capsule.querySelectorAll('button').length,
          },
          cards: cards.map((k) => ({
            side: k.closest('.pane').dataset.side,
            words: k.querySelector('p')?.textContent,
            retry: !!k.querySelector('button'),
          })),
        }
      })
      await context.close()
      return { seen, errors: errors.filter((e) => !/status of 503/.test(e)) }
    }
    const site = await look({ site: true, original: 'broken' })
    const own = await look({ words: true, original: 'broken' })
    assert(!site.errors.length && !own.errors.length, [...site.errors, ...own.errors].join('; '))
    assert(
      JSON.stringify(site.seen) ===
        JSON.stringify({
          capsule: {
            sign: 'alert',
            said: 'The original did not load',
            link: [`https://arxiv.org/pdf/${paper}`, 'Open on arXiv'],
            buttons: 0,
          },
          cards: [],
        }),
      `the website's: ${JSON.stringify(site.seen)}`,
    )
    assert(
      JSON.stringify(own.seen.cards) ===
        JSON.stringify([{ side: 'right', words: 'The original could not be read', retry: false }]),
      `the extension's: ${JSON.stringify(own.seen)}`,
    )
    return { site: site.seen, own: own.seen }
  },
)
await check(
  "chrome: the original lost and the translation not to be had now, by the website's words and rules: its page's bare bar (its way home and the reading options alone), the capsule telling the original's loss alone, no card; the extension's whole bar, its card with no retry (the session opens the original again by itself), no capsule (PDF-READER §6.6, §8.1)",
  async () => {
    const seg = indexOf['s1-columns'].seg
    modes[seg] = { kind: 'refused' }
    const look = async (x) => {
      const { page, context, errors } = await newPage({ path: 'chrome.html' })
      await page.evaluate((o) => window.__c.open('s1-columns', o), x)
      await waitFor(
        page,
        () => {
          const s = window.__c.reader?.state()
          return !!s?.original.lost && s.layer.s === 'refused'
        },
        null,
        20_000,
      )
      await page.waitForTimeout(900)
      const seen = await page.evaluate(() => {
        const zones = Object.fromEntries(
          [...document.querySelectorAll('header.bar > [data-zone]')].map((z) => [
            z.dataset.zone,
            [...z.querySelectorAll('[data-host], button, [role="radiogroup"]')]
              .filter((el) => !el.closest('[popover]'))
              .map((el) => el.dataset.host ?? el.getAttribute('aria-label')),
          ]),
        )
        const capsule = document.querySelector('.capsule:not([data-out])')
        return {
          zones,
          line: !!document.querySelector('.progress-line'),
          capsule: capsule && {
            kind: capsule.getAttribute('data-kind'),
            said: capsule.querySelector('.sr-only')?.textContent ?? capsule.textContent,
          },
          right: document.querySelector('.pane[data-side="right"] .card') && {
            words: document.querySelector('.pane[data-side="right"] .card p')?.textContent ?? null,
            retry: !!document.querySelector('.pane[data-side="right"] .card button'),
          },
        }
      })
      await context.close()
      return { seen, errors: errors.filter((e) => !/status of (503|404|429)/.test(e)) }
    }
    try {
      const site = await look({ site: true, slots: true, original: 'broken' })
      const own = await look({ words: true, slots: true, original: 'broken' })
      assert(!site.errors.length && !own.errors.length, [...site.errors, ...own.errors].join('; '))
      const en = { options: 'Reading options', zoom: 'Zoom in' }
      assert(
        JSON.stringify(site.seen.zones) === JSON.stringify({ lead: ['home'], centre: [], trail: [en.options] }) &&
          !site.seen.line &&
          site.seen.right === null &&
          site.seen.capsule?.kind === 'hint' &&
          site.seen.capsule.said === 'The original did not load',
        `the website's: ${JSON.stringify(site.seen)}`,
      )
      assert(
        own.seen.zones.lead?.includes('home') &&
          own.seen.zones.trail?.includes(en.zoom) &&
          own.seen.line &&
          // (its card, with no retry while the session opens the original again by itself: PDF-READER §8.1, flow-fixes F2)
          own.seen.right?.words === 'The original could not be read' &&
          !own.seen.right.retry &&
          own.seen.capsule === null,
        `the extension's: ${JSON.stringify(own.seen)}`,
      )
      return { site: site.seen, own: { capsule: own.seen.capsule, trail: own.seen.zones.trail?.length } }
    } finally {
      delete modes[seg]
    }
  },
)
await check(
  "chrome: our server at capacity, the open refused busy twice: the website's capsule says the wait and nothing of it (the spinner, nothing to press, one capsule all through), the display chosen standing, and goes on by itself; the extension's says the refusal, with no retry, and goes on by itself too (the coordinator's decision 5, 2026-11-11; PDF-READER §8.1, flow-fixes F2)",
  async () => {
    const seg = indexOf['s2-splits'].seg
    const look = async (x) => {
      modes[seg] = { kind: 'not-opened', prepareMs: 2500, busy: 2 }
      try {
        const { page, context, errors } = await newPage({ path: 'chrome.html' })
        await page.evaluate((o) => window.__c.open('s2-splits', o), x)
        const seen = []
        let layer = null
        const t0 = Date.now()
        while (Date.now() - t0 < 15_000) {
          const now = await page.evaluate(() => {
            const el = document.querySelector('.capsule:not([data-out])')
            return {
              layer: window.__c.reader?.state().layer.s ?? null,
              display: window.__c.reader?.state().view.display ?? null,
              capsule: el && {
                kind: el.getAttribute('data-kind'),
                said: el.querySelector('.sr-only')?.textContent ?? '',
                spinner: !!el.querySelector('svg.spin'),
                retry: !!el.querySelector('button[data-action]'),
              },
            }
          })
          const key = JSON.stringify([now.capsule, now.display])
          if (seen.at(-1)?.key !== key) seen.push({ key, ...now })
          layer = now.layer
          if (layer === 'ready') break
          await page.waitForTimeout(100)
        }
        const opens = v2log.filter((e) => e.what === 'open').length
        await context.close()
        return {
          seen: seen.map(({ key: _, ...s }) => s),
          layer,
          opens,
          errors: errors.filter((e) => !/status of 404/.test(e)),
        }
      } finally {
        delete modes[seg]
      }
    }
    const before = v2log.length
    const site = await look({ site: true })
    const own = await look({})
    assert(!site.errors.length && !own.errors.length, [...site.errors, ...own.errors].join('; '))
    const capsules = (x) => x.seen.map((s) => s.capsule).filter(Boolean)
    assert(
      capsules(site).length > 0 &&
        capsules(site).every((c) => c.kind === 'progress' && c.spinner && !c.retry && /^(first|rest)/.test(c.said)) &&
        // (a wait, not a refusal: the display chosen stands throughout, nothing jumps when the open is taken; flow-fixes F5)
        site.seen.every((x) => x.display !== 'original') &&
        site.layer === 'ready',
      `the website's: ${JSON.stringify(site.seen)}`,
    )
    assert(
      capsules(own).some((c) => c.kind === 'notNow') && !capsules(own).some((c) => c.retry) && own.layer === 'ready',
      `the extension's: ${JSON.stringify(own.seen)}`,
    )
    return {
      site: capsules(site).map((c) => `${c.kind}:${c.said}`),
      own: capsules(own).map((c) => c.kind),
      asks: v2log.length - before,
    }
  },
)
await check(
  'chrome: the wait in a host’s words, every frame of a paper made for the first time: one capsule from the open to the end, nothing to read, then the rest with a number that only grows, from the frame its first page is there to its last and then to 100, the line at the bar’s foot the same; a first page that comes after the one below it waited for still, and its words in the way of no link under them; a narrow window on the original from its first frame until the reader chooses, and one that opens a paper made before on the translation as its page is there (PDF-READER §5, §6.6)',
  async () => {
    const seg = indexOf['s5-links'].seg
    const watch = async (o, viewport, made) => {
      if (!made) modes[seg] = { kind: 'not-opened', prepareMs: 1500, runningMs: 3000 }
      try {
        const { page, context, errors } = await newPage({ path: 'chrome.html', viewport })
        // (a row each frame that differs, read once it is painted, the document area measured in it by then: what the capsule
        // says, the line, the display chosen, whether the translation's first page is there; and every capsule there was)
        await page.evaluate(() => {
          const rows = []
          window.__rows = rows
          window.__capsules = new Set()
          const painted = new MessageChannel()
          const look = () => requestAnimationFrame(() => painted.port2.postMessage(0))
          painted.port1.onmessage = () => {
            const line = document.querySelector('.progress-line')
            const at = [...document.querySelectorAll('.seg.display [role="radio"]')]
            const capsule = document.querySelector('.capsule')
            if (capsule) window.__capsules.add(capsule)
            const row = [
              capsule && !capsule.hasAttribute('data-out') ? window.__c.waits : null,
              line?.hasAttribute('data-on') ? Math.round(100 * Number(line.style.getPropertyValue('--p'))) : null,
              ['original', 'bilingual', 'translation'][at.findIndex((x) => x.getAttribute('aria-checked') === 'true')],
              !!document.querySelector('.pane[data-side="right"] .axt-slot')?.querySelector('.axt-over'),
            ]
            if (at.length && JSON.stringify(rows.at(-1)) !== JSON.stringify(row)) rows.push(row)
            look()
          }
          look()
        })
        await page.evaluate((x) => window.__c.open('s5-links', x), { site: true, narrow: 'shown', ...o })
        // (a link of the page under the capsule, whose words are what a press there falls on)
        if (o.late) {
          await page.waitForSelector('.capsule')
          const at = await page.evaluate(() => {
            const { left, top, width, height } = document.querySelector('.capsule').getBoundingClientRect()
            const link = document.body.appendChild(document.createElement('a'))
            link.href = '#under'
            link.style.cssText = `position:fixed;z-index:6;left:${left}px;top:${top}px;width:${width}px;height:${height}px`
            return [left + width / 2, top + height / 2]
          })
          await page.mouse.click(...at)
          assert((await page.evaluate(() => location.hash)) === '#under', 'the capsule took the press')
        }
        const over = () => window.__rows.some((r) => r[0]) && !window.__rows.at(-1)[0]
        await waitFor(page, over, null, 25_000).catch(async (e) => {
          throw new Error(`${e.message} ${JSON.stringify(await page.evaluate(() => window.__rows))}`)
        })
        await page.waitForTimeout(800)
        const rows = await page.evaluate(() => window.__rows)
        const capsules = await page.evaluate(() => window.__capsules.size)
        await context.close()
        assert(capsules === 1, `${capsules} capsules`)
        const said = rows.filter(([w]) => w).map(([w, line, , there]) => ({ w: w.split(' '), line, there }))
        const ns = said.map(({ w }) => Number(w[1]))
        assert(!errors.filter((e) => !/status of 404/.test(e)).length, errors.join('; '))
        assert(
          ns.every((n, i) => n >= 1 && (!i || n >= ns[i - 1])),
          `the number: ${ns}`,
        )
        assert(
          said.every(({ w, line }) => (w[0] === 'rest' ? line === Number(w[1]) : line === null)),
          `the line: ${JSON.stringify(rows)}`,
        )
        const stages = [...rows.map(([w]) => w?.split(' ')[0] || '-')].filter((x, i, a) => x !== a[i - 1])
        const shown = rows.map((r) => r[2]).filter((x, i, a) => x !== a[i - 1])
        return { rows, stages: stages.join(' '), shown: shown.join(' '), last: ns.at(-1) }
      } finally {
        delete modes[seg]
      }
    }
    const wide = await watch({}, { width: 1280, height: 900 })
    assert(wide.stages === 'first rest -' && wide.shown === 'bilingual', JSON.stringify(wide.rows))
    // (the first stage ends with the first page of the translation, a frame or two after it)
    const before = ({ rows }) => rows.filter(([w, , , there]) => w?.startsWith('rest') && !there)
    const late = wide.rows.filter(([w, , , there]) => w?.startsWith('first') && there)
    assert(!before(wide).length && late.length <= 2, `the stage and the page: ${JSON.stringify(wide.rows)}`)
    assert(wide.last === 100, `ends at ${wide.last}`)
    // (its page is in view and shows nothing yet, whatever the pages out of it have)
    lateFace.hold = new Promise((f) => setTimeout(f, 3000))
    const held = await watch({ late: [1] }, { width: 1280, height: 900 }, true)
    const from = held.rows.findIndex(([w]) => w)
    assert(
      held.rows.slice(from).every(([w, , , there]) => w || there),
      `nothing said of a page still to come: ${JSON.stringify(held.rows)}`,
    )
    const phone = await watch({}, { width: 390, height: 844 })
    assert(phone.stages === 'first rest -' && phone.shown === 'original', JSON.stringify(phone.rows))
    const again = await watch({}, { width: 390, height: 844 }, true)
    assert(again.shown === 'original translation' && !before(again).length, JSON.stringify(again.rows))
    const moved = again.rows.find((r) => r[2] === 'translation')
    assert(moved[3], `moved to the translation before it was there: ${JSON.stringify(again.rows)}`)
    return { wide: [wide.stages, wide.last], phone: [phone.stages, phone.last], again: again.stages }
  },
)
await check(
  "chrome: a narrow window while the paper is made, by the website's rule: the original held, the switch at the original, and the translation chosen there shown, which is written; the extension's shows the translation alone from the first (L11 second round, gap 7; PDF-READER §6.6)",
  async () => {
    const seg = indexOf['s2-splits'].seg
    const look = async (x) => {
      modes[seg] = { kind: 'not-opened', prepareMs: 1500, runningMs: 8000 }
      try {
        const { page, context, errors } = await newPage({ path: 'chrome.html', viewport: { width: 700, height: 900 } })
        await page.evaluate((o) => window.__c.open('s2-splits', o), x)
        await waitFor(page, () => window.__c.reader?.state().layer.s === 'preparing', null, 20_000)
        await page.waitForTimeout(300)
        const radios = () =>
          page.evaluate(() => {
            const w = window.__c.words('en')
            return [w.original, w.bilingual, w.translation].map(
              (n) =>
                document
                  .querySelector(`.seg.display [role="radio"][aria-label="${n}"]`)
                  ?.getAttribute('aria-checked') ?? null,
            )
          })
        const preparing = {
          shown: await page.evaluate(() => window.__c.reader.state().view.display),
          radios: await radios(),
        }
        let pressed = null
        if (x.site) {
          await waitFor(page, () => window.__c.reader?.state().layer.s === 'ready', null, 20_000)
          const before = await page.evaluate(() => window.__c.reader.state().view.display)
          const name = await page.evaluate(() => window.__c.words('en').translation)
          await page.locator(`.seg.display [role="radio"][aria-label="${name}"]`).click()
          await waitFor(page, () => window.__c.controller.getState().display === 'translation', null, 10_000)
          await waitFor(page, () => (window.__c.reader?.probe().laidPages ?? 0) > 0, null, 20_000)
          pressed = {
            before,
            after: await page.evaluate(() => window.__c.reader.state().view.display),
            writes: await page.evaluate(() => window.__c.writes.map((w) => w.display).filter(Boolean)),
            radios: await radios(),
          }
        } else await waitFor(page, () => (window.__c.reader?.probe().laidPages ?? 0) > 0, null, 25_000)
        const trail = await page.evaluate(() => window.__c.trail.map((r) => `${r.phase}:${r.display}`))
        await context.close()
        return { preparing, pressed, trail, errors: errors.filter((e) => !/status of 404/.test(e)) }
      } finally {
        delete modes[seg]
      }
    }
    const site = await look({ site: true, narrow: 'shown' })
    const own = await look({})
    assert(!site.errors.length && !own.errors.length, [...site.errors, ...own.errors].join('; '))
    assert(
      site.preparing.shown === 'original' &&
        JSON.stringify(site.preparing.radios) === '["true","false","false"]' &&
        site.pressed?.before === 'original' &&
        site.pressed.after === 'translation' &&
        JSON.stringify(site.pressed.writes) === '["translation"]' &&
        JSON.stringify(site.pressed.radios) === '["false","false","true"]',
      `the website's: ${JSON.stringify(site)}`,
    )
    assert(
      own.preparing.shown === 'bilingual' && !own.trail.slice(1).some((t) => t.endsWith(':original')),
      `the extension's: ${JSON.stringify(own)}`,
    )
    return { site: { preparing: site.preparing, pressed: site.pressed }, own: own.preparing }
  },
)
await check(
  "reader: our server's word on arXiv's HTML version taken before any ask of arXiv's; a host's link in its own words (L11 second round, gap 5)",
  async () => {
    const seg = indexOf['s1-columns'].seg
    const paper = indexOf['s1-columns'].paper
    const out = {}
    for (const html of [true, false]) {
      modes[seg] = { kind: 'cannot', html }
      try {
        const { page, context, errors } = await newPage({ path: 'chrome.html' })
        const asked = []
        page.on('request', (r) => {
          if (/^https:\/\/arxiv\.org\/html\//.test(r.url())) asked.push(r.url())
        })
        await page.evaluate(() => window.__c.open('s1-columns', { words: true }))
        await waitFor(page, () => window.__c.reader?.state().layer.s === 'refused', null, 20_000)
        await page.waitForTimeout(600)
        const seen = await page.evaluate(() => {
          const a = document.querySelector('.capsule[data-kind="unavailable"] a[data-action]')
          return {
            html: window.__c.reader.state().paper.html,
            link: a && [a.getAttribute('href'), a.textContent],
          }
        })
        await context.close()
        assert(!errors.length, errors.join('; '))
        out[html] = { ...seen, asked }
      } finally {
        delete modes[seg]
      }
    }
    assert(
      out.true.html === `https://arxiv.org/html/${paper}#readarxiv` &&
        JSON.stringify(out.true.link) === '["https://example.org/store","Install the extension"]' &&
        !out.true.asked.length,
      `arXiv has one: ${JSON.stringify(out.true)}`,
    )
    assert(
      out.false.html === null && out.false.link === null && !out.false.asked.length,
      `none: ${JSON.stringify(out.false)}`,
    )
    return out
  },
)
await check(
  "reader: a face that cannot be had is the reader's state, the pages laid in its fallback (L11 second round, gap 6), and the chrome's capsule says so in the catalogue's sentence (UI.md S-R-28)",
  async () => {
    const { page, context, errors } = await chromeLaid('s1-columns', { faces: 'missing' })
    await waitFor(page, () => window.__c.reader.state().faces === 'lost', null, 10_000)
    // (the chrome's toast, its words told whole to a screen reader: the catalogue's sentence in the page's language, English)
    await waitFor(page, () => !!document.querySelector('.capsule[data-kind="toast"]'), null, 5_000)
    const st = await page.evaluate(() => ({
      faces: window.__c.reader.state().faces,
      laid: window.__c.reader.probe().laidPages,
      said: document.querySelector('.capsule[data-kind="toast"] .sr-only')?.textContent ?? null,
    }))
    const fine = await chromeLaid('s1-columns', {})
    await fine.page.waitForTimeout(600)
    const other = await fine.page.evaluate(() => ({
      faces: window.__c.reader.state().faces,
      toast: !!document.querySelector('.capsule[data-kind="toast"]'),
    }))
    await context.close()
    await fine.context.close()
    assert(
      !errors.filter((e) => !/status of 404/.test(e)).length && !fine.errors.length,
      [...errors, ...fine.errors].join('; '),
    )
    assert(
      st.faces === 'lost' &&
        st.laid > 0 &&
        st.said === 'Some fonts could not be loaded. The translation appears once they load.' &&
        other.faces === null &&
        !other.toast,
      `faces ${JSON.stringify({ st, other })}`,
    )
    return { ...st, other }
  },
)

// ---------------------------------------------------------------- a slice lost for now (compose/served.ts heal)
/** s1-columns opened in German with no engine, over our own stand-in faces answered by `plan` (standIn; null: the site's faces
 *  this machine has, siteRoute): the page's record of each change of the document's fonts (the served faces added in one
 *  stretch), of the reader's faces state as it changes, and of each drawing of the translation made (whether its text holds a
 *  'b', the stand-in slice a plan fails) */
async function standInLaid(plan) {
  standIn = plan ? { plan, log: [] } : null
  const opened = await newPage()
  await opened.page.evaluate(() => {
    const add = document.fonts.add.bind(document.fonts)
    window.__adds = []
    let open = null
    document.fonts.add = (f) => {
      const family = f.family.replace(/"/g, '')
      if (family.startsWith('axt-')) {
        if (!open) {
          const now = []
          open = now
          window.__adds.push(now)
          queueMicrotask(() => {
            open = null
          })
        }
        open.push(`${family} ${f.weight} ${f.style} ${f.unicodeRange}`)
      }
      return add(f)
    }
    window.__drawn = []
    new MutationObserver(() => {
      for (const svg of document.querySelectorAll('.axt-over > svg')) {
        if (svg.__seen) continue
        svg.__seen = true
        window.__drawn.push({
          b: (svg.textContent ?? '').includes('b'),
          faces: window.__h.readers[0]?.reader.state().faces ?? null,
        })
      }
    }).observe(document.body, { childList: true, subtree: true })
  })
  await opened.page.evaluate(() => window.__h.reader('s1-columns', { host: 'web', typeset: true, target: 'de' }))
  await opened.page.evaluate(() => {
    const r = window.__h.readers[0].reader
    window.__faces = [r.state().faces]
    r.subscribe(() => {
      const f = r.state().faces
      if (window.__faces.at(-1) !== f) window.__faces.push(f)
    })
  })
  return opened
}
/** the stand-in's 'b' files asked, each with the times of its asks (ms, from its first) */
const bAsks = () => {
  const by = new Map()
  for (const x of standIn?.log ?? [])
    if (x.path.startsWith('/static-fonts/01')) by.set(x.path, [...(by.get(x.path) ?? []), x.at])
  return [...by].map(([path, at]) => ({ path, at: at.map((t) => Math.round(t - (at[0] ?? 0))) }))
}
/** a page's errors but the stand-in's asks aborted or cut short on purpose */
const unplanned = (errors) =>
  errors.filter((e) => !/ERR_CONNECTION_ABORTED|ERR_CONTENT_LENGTH_MISMATCH|status of 404/.test(e))
/** the timers' slack allowed under the pace, ms (a wait is never shorter than it was set; the log's clock is the harness's) */
const SLACK_MS = 50
await check(
  "reader: a face's slice failing for now twice, then served (our own stand-in faces): its units the original's after the second failure, the notice told once, then laid in place without a reload (faces-heal F1-F3)",
  async () => {
    const { page, context, errors } = await standInLaid((k, n) => (k === 1 && n <= 4 ? 'drop' : 'file'))
    try {
      await page.evaluate(() => {
        window.__same = true
      })
      await waitFor(page, () => window.__drawn.some((d) => d.b), null, 30_000)
      await page.waitForTimeout(1500)
      const st = await page.evaluate(() => ({
        faces: window.__faces,
        drawn: window.__drawn,
        same: window.__same === true,
        laid: window.__h.readers[0].reader.probe().laidPages,
      }))
      const asks = bAsks()
      const firstB = st.drawn.findIndex((d) => d.b)
      assert(!unplanned(errors).length, unplanned(errors).join('; '))
      // (a file another face's ask first met once the first came, failing twice in its turn, may still be on its way)
      assert(
        asks.every((a) => a.at.length <= 5) &&
          asks.some(
            (a) => a.at.length === 5 && a.at[4] - a.at[3] >= BACKOFF_MS - SLACK_MS && a.at[1] >= RETRY_MS - SLACK_MS,
          ),
        `the 'b' files' asks: ${JSON.stringify(asks)}`,
      )
      assert(
        JSON.stringify(st.faces) === JSON.stringify([null, 'lost']),
        `the faces state: ${JSON.stringify(st.faces)}`,
      )
      assert(
        st.same && firstB > 0 && st.drawn.slice(0, firstB).some((d) => !d.b && d.faces === 'lost'),
        `the drawings: ${JSON.stringify(st.drawn)}`,
      )
      return { asks, faces: st.faces, drawn: st.drawn.map((d) => (d.b ? 'b' : '-')).join(''), laid: st.laid }
    } finally {
      standIn = null
      await context.close()
    }
  },
)
await check(
  "reader: a face's slice not there (404; our own stand-in faces): its units the original's for the visit, the page laid with the rest, the slice asked no more (faces-heal F3)",
  async () => {
    const { page, context, errors } = await standInLaid((k) => (k === 1 ? 404 : 'file'))
    try {
      await waitFor(page, () => window.__drawn.length > 0 && window.__faces.includes('lost'), null, 30_000)
      await page.waitForTimeout(8000)
      const st = await page.evaluate(() => ({
        faces: window.__faces,
        drawn: window.__drawn,
        laid: window.__h.readers[0].reader.probe().laidPages,
      }))
      const asks = bAsks()
      assert(!unplanned(errors).length, unplanned(errors).join('; '))
      assert(asks.length > 0 && asks.every((a) => a.at.length === 1), `the 'b' files' asks: ${JSON.stringify(asks)}`)
      assert(
        JSON.stringify(st.faces) === JSON.stringify([null, 'lost']),
        `the faces state: ${JSON.stringify(st.faces)}`,
      )
      assert(st.laid > 0 && !st.drawn.some((d) => d.b), `the drawings: ${JSON.stringify(st)}`)
      return { asks, laid: st.laid, drawn: st.drawn.length }
    } finally {
      standIn = null
      await context.close()
    }
  },
)
await check(
  "reader: a face's slice failing for ever (our own stand-in faces): the page laid with the rest, the slice asked again at the session's pace (backoff after each ask, each ask asked once more after RETRY_MS) and no faster, over 14 s from its first ask, no page laid again for an ask that failed (faces-heal F1, F3)",
  async () => {
    const { page, context, errors } = await standInLaid((k) => (k === 1 ? 'drop' : 'file'))
    try {
      // (both pages drawn: the page after the middle one is laid once the middle one is in place, which waits here for its
      // failing slice to be told lost (two asks, RETRY_MS apart); its own lays, a failing slice's, come after)
      await waitFor(page, () => window.__drawn.length > 1 && window.__faces.includes('lost'), null, 30_000)
      await page.waitForTimeout(1000)
      const lays = await page.evaluate(() => window.__h.readers[0].reader.probe().lays)
      const first = Math.min(
        ...(standIn?.log ?? []).filter((x) => x.path.startsWith('/static-fonts/01')).map((x) => x.at),
      )
      await page.waitForTimeout(Math.max(0, first + 14_000 - performance.now()))
      const asks = bAsks()
      const st = await page.evaluate(() => ({
        faces: window.__faces,
        drawn: window.__drawn,
        laid: window.__h.readers[0].reader.probe().laidPages,
        lays: window.__h.readers[0].reader.probe().lays,
      }))
      assert(!unplanned(errors).length, unplanned(errors).join('; '))
      // (each ask two fetches, RETRY_MS apart; the k-th ask again begins backoff(k) after the ask before it ended, its second
      // fetch: 3, 6, 11 s from the first ask, the next at 20)
      const paced = (at) => {
        for (let j = 0; 2 * j + 1 < at.length; j++) if (at[2 * j + 1] - at[2 * j] < RETRY_MS - SLACK_MS) return false
        for (let k = 1; 2 + 2 * k < at.length; k++)
          if (at[2 + 2 * k] - at[1 + 2 * k] < backoff(k) - SLACK_MS) return false
        return at.length <= 10
      }
      const within = (a) => a.at.filter((t) => t <= 14_000)
      assert(
        asks.every((a) => paced(within(a))) && asks.some((a) => within(a).length >= 8),
        `the 'b' files' asks: ${JSON.stringify(asks)}`,
      )
      assert(
        JSON.stringify(st.faces) === JSON.stringify([null, 'lost']),
        `the faces state: ${JSON.stringify(st.faces)}`,
      )
      assert(
        st.laid > 0 && !st.drawn.some((d) => d.b) && st.lays === lays,
        `the page: ${JSON.stringify({ ...st, lays0: lays })}`,
      )
      return { asks, laid: st.laid, lays: st.lays }
    } finally {
      standIn = null
      await context.close()
    }
  },
)
for (const how of ['big', 'nofont']) {
  await check(
    `reader: a face's slice whose file is wrong (${how === 'big' ? 'a body past its bound' : 'bytes no face is made of'}; our own stand-in faces): the file's, not the link's: asked once, its units the original's for the visit, the notice told once, never asked again over 8 s (faces-heal, the coordinator's ruling)`,
    async () => {
      const { page, context, errors } = await standInLaid((k) => (k === 1 ? how : 'file'))
      try {
        await waitFor(page, () => window.__drawn.length > 0 && window.__faces.includes('lost'), null, 30_000)
        const first = Math.min(
          ...(standIn?.log ?? []).filter((x) => x.path.startsWith('/static-fonts/01')).map((x) => x.at),
        )
        await page.waitForTimeout(Math.max(0, first + 8000 - performance.now()))
        const st = await page.evaluate(() => ({
          faces: window.__faces,
          drawn: window.__drawn,
          laid: window.__h.readers[0].reader.probe().laidPages,
        }))
        const asks = bAsks()
        assert(!unplanned(errors).length, unplanned(errors).join('; '))
        assert(asks.length > 0 && asks.every((a) => a.at.length === 1), `the 'b' files' asks: ${JSON.stringify(asks)}`)
        assert(
          JSON.stringify(st.faces) === JSON.stringify([null, 'lost']),
          `the faces state: ${JSON.stringify(st.faces)}`,
        )
        assert(st.laid > 0 && !st.drawn.some((d) => d.b), `the drawings: ${JSON.stringify(st)}`)
        return { asks, laid: st.laid, drawn: st.drawn.length }
      } finally {
        standIn = null
        await context.close()
      }
    },
  )
}
await check(
  "reader: a face's slice whose body the link cuts short twice (its length declared, half its bytes, the connection closed; our own stand-in faces), then served: the link's: lost for now, asked again after BACKOFF_MS, laid in place (faces-heal, the coordinator's ruling)",
  async () => {
    const { page, context, errors } = await standInLaid((k, n) => (k === 1 && n <= 2 ? 'cut' : 'file'))
    try {
      await waitFor(page, () => window.__drawn.some((d) => d.b), null, 30_000)
      await page.waitForTimeout(1500)
      const st = await page.evaluate(() => ({ faces: window.__faces, drawn: window.__drawn }))
      const asks = bAsks()
      assert(!unplanned(errors).length, unplanned(errors).join('; '))
      // (a body that breaks is not asked again within its ask: two asks, one fetch each, then the heal's)
      assert(
        asks.every((a) => a.at.length <= 3) &&
          asks.some((a) => a.at.length === 3 && a.at[2] - a.at[1] >= BACKOFF_MS - SLACK_MS),
        `the 'b' files' asks: ${JSON.stringify(asks)}`,
      )
      assert(
        JSON.stringify(st.faces) === JSON.stringify([null, 'lost']),
        `the faces state: ${JSON.stringify(st.faces)}`,
      )
      const firstB = st.drawn.findIndex((d) => d.b)
      assert(firstB > 0 && st.drawn.slice(0, firstB).some((d) => !d.b), `the drawings: ${JSON.stringify(st.drawn)}`)
      return { asks, faces: st.faces, drawn: st.drawn.map((d) => (d.b ? 'b' : '-')).join('') }
    } finally {
      standIn = null
      await context.close()
    }
  },
)
for (const faces of ['stand-in', 'site']) {
  await check(
    `reader: no failure (${faces === 'site' ? "the site's faces this machine has" : 'our own stand-in faces'}): the asks of the faces, their order, the changes of the document's fonts and what is drawn, printed for a comparison with the base (faces-heal F4)`,
    async () => {
      if (faces === 'site' && !siteHas) return { skipped: siteNone }
      const { page, context, errors } = await standInLaid(faces === 'site' ? null : () => 'file')
      try {
        await waitFor(page, () => window.__drawn.length > 0, null, 30_000)
        await page.waitForTimeout(3000)
        const st = await page.evaluate(() => ({
          asked: window.__h.readers[0].asked.map((a) => a.url).filter((u) => /^\/(static-fonts|hyph)\//.test(u)),
          adds: window.__adds,
          faces: window.__faces,
          texts: [...document.querySelectorAll('.axt-over > svg')].map((s) => s.textContent ?? ''),
          probe: window.__h.readers[0].reader.probe(),
        }))
        assert(!errors.length, errors.join('; '))
        assert(st.texts.length > 0 && st.texts.some((t) => t.includes('b')), `drawn: ${JSON.stringify(st.texts)}`)
        const digest = (v) => createHash('sha256').update(JSON.stringify(v)).digest('hex').slice(0, 16)
        return {
          asks: st.asked.length,
          slices: st.asked.filter((u) => u.endsWith('.woff2')).length,
          asksDigest: digest(st.asked),
          asksSortedDigest: digest([...st.asked].sort()),
          fontChanges: st.adds.length,
          facesAdded: st.adds.flat().length,
          addsDigest: digest(st.adds),
          faces: st.faces,
          drawings: st.texts.length,
          textsDigest: digest([...st.texts].sort()),
          laidPages: st.probe.laidPages,
          lays: st.probe.lays,
        }
      } finally {
        standIn = null
        await context.close()
      }
    },
  )
}
await check(
  "reader: a paper arXiv does not have: the state says why (the original not found, the layer refused as not found), for the host's own page (L11 difference 3)",
  async () => {
    const { page, context, errors } = await newPage()
    await page.evaluate(() => window.__h.reader('s1-columns', { host: 'web', paper: '2600.09999v1' }))
    await waitFor(page, () => {
      const s = window.__h.readers[0].reader.state()
      return s.original.s === 'failed' && s.layer.s === 'refused'
    })
    const st = await page.evaluate(() => window.__h.readers[0].reader.state())
    await context.close()
    // (our server's 404s, of the original and of the follow, are the browser's console lines, and expected)
    assert(!errors.filter((e) => !/status of 404/.test(e)).length, errors.join('; '))
    assert(
      st.original.why === 'not-found' && st.layer.why === 'not-found' && !st.crashed,
      `state ${JSON.stringify([st.original, st.layer, st.crashed])}`,
    )
    return { original: st.original, layer: st.layer }
  },
)
await check(
  "reader: PDF.js's legacy build handed by the host: its modules and its worker, the pages drawn and laid as on the modern (L11 gap 3)",
  async () => {
    const from = server.log.length
    const { page, context, errors } = await newPage()
    await page.evaluate(() => window.__h.reader('s1-columns', { host: 'web', legacy: true }))
    await readerLaid(page)
    const st = await page.evaluate(() => window.__h.readers[0].reader.state())
    const p = await probe(page)
    const scripts = await page.evaluate(() =>
      performance
        .getEntriesByType('resource')
        .map((e) => new URL(e.name).pathname)
        .filter((x) => x.endsWith('.js') || x.endsWith('.mjs')),
    )
    await context.close()
    const asked = server.log.slice(from).map((x) => x.path)
    assert(!errors.length, errors.join('; '))
    const workers = asked.filter((x) => x.endsWith('pdf.worker.min.mjs'))
    assert(
      workers.length > 0 && workers.every((x) => /\/pdfjs\/[\d.]+\/legacy\/pdf\.worker\.min\.mjs$/.test(x)),
      `the workers asked: ${JSON.stringify(workers)}`,
    )
    assert(
      st.original.s === 'open' && st.layer.s === 'ready' && p.laidPages > 0,
      `state ${JSON.stringify([st.original, st.layer])}`,
    )
    return { workers: [...new Set(workers)], laidPages: p.laidPages, chunks: scripts.length }
  },
)
// (PDF-READER §11.5: PDF.js's viewer answered 503 on a page that holds no kit yet, each build on a page of its own, so that the
// chunk refused is that build's. The reader ends by itself: its host, which never closes it here, is told once, of a state that
// says so, and nothing is asked from that telling on, past the session's gate (1.5 s) too; the asks' bounds, 30 s, are the unit
// tests' under their clock. No promise is left rejected unheard, which a page error would be)
for (const build of ['modern', 'legacy'])
  await check(
    `reader: PDF.js's ${build} build cannot be loaded (its viewer answered 503): the reader ends by itself, its host told once, nothing asked since, nothing drawn, nothing left`,
    async () => {
      const { page, context } = await newPage()
      const refused = []
      const pageErrors = []
      page.on('pageerror', (e) => pageErrors.push(String(e)))
      await page.route(/\/assets\/pdf_viewer-[^/]+\.js$/, (route) => {
        refused.push(route.request().url())
        return route.fulfill({ status: 503, body: '' })
      })
      await page.evaluate(async (legacy) => {
        await window.__h.reader('s1-columns', { host: 'web', legacy })
        const { reader, asked } = window.__h.readers[0]
        // (each telling: whether the reader said it had ended, and the asks its host had been given by then)
        window.__tells = []
        reader.subscribe(() => window.__tells.push({ ended: !!reader.state().ended, asks: asked.length }))
      }, build === 'legacy')
      await waitFor(page, () => window.__h.readers[0].reader.state().ended)
      await page.waitForTimeout(2_000)
      const st = await page.evaluate(() => {
        const r = window.__h.readers[0]
        const s = r.reader.state()
        return {
          tells: window.__tells,
          asks: r.asked.length,
          crashed: s.crashed,
          original: s.original.s,
          pages: s.view.sides.left.pages,
          canvases: r.root.querySelectorAll('canvas').length,
          left: { children: r.root.childElementCount, cls: r.root.className, probe: r.reader.probe() },
        }
      })
      await context.close()
      const ended = st.tells.filter((t) => t.ended)
      assert(
        ended.length === 1 && st.tells.at(-1).ended && st.crashed,
        `told of the end once, and nothing after it: ${JSON.stringify([st.tells, st.crashed])}`,
      )
      assert(st.asks === ended[0].asks, `asked since the telling: ${st.asks - ended[0].asks}`)
      assert(refused.length === 1, `the viewer asked: ${JSON.stringify(refused)}`)
      assert(
        st.original !== 'open' && st.pages === 0 && st.canvases === 0,
        `drawn: ${JSON.stringify([st.original, st.pages, st.canvases])}`,
      )
      assert(
        st.left.children === 0 &&
          st.left.cls === '' &&
          st.left.probe.live === 0 &&
          st.left.probe.clockDue === 0 &&
          st.left.probe.workers === 0,
        `left by a reader no host closed: ${JSON.stringify(st.left)}`,
      )
      assert(!pageErrors.length, `page errors: ${JSON.stringify(pageErrors)}`)
      return { refused: refused.length, tells: st.tells.length, asks: st.asks }
    },
  )
// (PDF-READER §11.5: the original's worker script answered 503, or its connection cut, PDF.js's library and viewer served: the
// worker fails before its first message, PDF.js waits on it for ever, and the reader, the extension's (its rows made here),
// ends there: told once, nothing asked or translated since, through the session's gate and 125 s on its clock, nothing live.
// Served whole and throwing 180 ms after it started, past its first message, the worker ends nothing: the original opens and the
// units are translated, as the two above would have been)
for (const [fault, what] of [
  ['503', 'script answered 503: the reader ends, told once, nothing asked or translated since'],
  ['reset', 'script cut off: the reader ends, told once, nothing asked or translated since'],
  ['runtime', 'throws once it has started: the reader goes on, its original open, its units translated'],
])
  await check(`reader: the original's worker ${what}`, async () => {
    const { page, context } = await newPage()
    try {
      workerFault = fault
      await page.clock.install()
      await page.evaluate(async () => {
        // (the worker's errors counted where they land, at the Worker the page made)
        window.__workerErrors = 0
        window.Worker = class extends Worker {
          constructor(...a) {
            super(...a)
            this.addEventListener('error', () => window.__workerErrors++)
          }
        }
        await window.__h.reader('s1-columns', { host: 'ext' })
        const { reader, asked } = window.__h.readers[0]
        // (the asks made by each telling of the end)
        window.__ends = []
        reader.subscribe(() => {
          if (reader.state().ended) window.__ends.push(asked.length)
        })
      })
      await waitFor(page, () => window.__workerErrors > 0)
      await page.clock.fastForward(125_000)
      await page.waitForTimeout(250)
      const st = await page.evaluate(() => {
        const { reader, asked, translated } = window.__h.readers[0]
        const s = reader.state()
        return {
          ends: window.__ends,
          asks: asked.length,
          translated: translated.reduce((n, t) => n + t.ids.length, 0),
          live: reader.probe().live,
          original: s.original.s,
          pages: s.view.sides.left.pages,
        }
      })
      if (fault === 'runtime')
        assert(!st.ends.length && st.original === 'open' && st.pages > 0 && st.translated > 0, JSON.stringify(st))
      else assert(st.ends.length === 1 && st.ends[0] === st.asks && !st.translated && !st.live, JSON.stringify(st))
      return st
    } finally {
      workerFault = null
      await context.close()
    }
  })
/** the original's workers the page makes, numbered from 1 (`__originals`), those numbered in `fails` failing before their first
 *  message: their script answered 503 (`503`) or their making throwing (`ctor`). Kept: the failed ones ended (`__ended`), and,
 *  as each original's worker from the third on is made, the workers the reader held then (`__held`, its probe's) */
const failOriginals = (page, fault, fails) =>
  page.evaluate(
    ([fault, fails]) => {
      Object.assign(window, { __originals: 0, __ended: [], __held: [] })
      window.Worker = class extends Worker {
        constructor(url, o) {
          const n = o?.name === 'axt-original' ? ++window.__originals : 0
          if (n > 2) window.__held.push(window.__h.readers[0].reader.probe().workers)
          const fail = fails.includes(n)
          if (fail && fault === 'ctor') throw new Error('no worker')
          super(fail ? `${url}?fault=503` : url, o)
          this.failed = fail ? n : 0
        }
        terminate() {
          if (this.failed) window.__ended.push(this.failed)
          super.terminate()
        }
      }
    },
    [fault, fails],
  )
/** the first reader's host told of its end (`__ends`, each telling that says so) */
const countEnds = (page) =>
  page.evaluate(() => {
    const { reader } = window.__h.readers[0]
    window.__ends = 0
    reader.subscribe(() => {
      if (reader.state().ended) window.__ends++
    })
  })
/** what a check of the original made again reads once it is open again: the ends told, the state's, the pages laid and left */
const againRead = (page) =>
  page.evaluate(() => {
    const { reader } = window.__h.readers[0]
    const s = reader.state()
    return {
      ends: window.__ends,
      ended: !!s.ended,
      crashed: s.crashed,
      original: s.original,
      layer: s.layer.s,
      left: s.view.sides.left.pages,
      laid: reader.probe().laidPages,
      originals: window.__originals,
      failedEnded: window.__ended,
      held: window.__held,
    }
  })
// (PDF-READER §11.5: the layer made again over another file once the reader has read (REHEAD, a newer head the follow brings):
// the original opened again on our copy of the new file, its worker failing before its first message, once (its script answered
// 503, its making throwing) or four times in a row. The session's original worker has spoken, so no start failed: the original
// failed as the network fails it, read again a second on, its pages laid again once a worker starts, as many as before; never
// the reader's end, its host told of none; each failed worker ended before the next is made, the reader holding none of them)
for (const [host, fault, times] of [
  ['web', '503', 1],
  ['web', 'ctor', 1],
  ['ext', '503', 1],
  ['ext', 'ctor', 1],
  ['ext', '503', 4],
])
  await check(
    `reader: the original made again once the reader has read (a new head), its worker lost ${times === 1 ? 'once' : `${times} times in a row`} (${fault}), ${host}: read again and laid again, never the end`,
    async () => {
      const seg = indexOf['s1-columns'].seg
      modes[seg] = { kind: 'rehead', switched: false }
      const { page, context } = await newPage()
      const pageErrors = []
      page.on('pageerror', (e) => pageErrors.push(String(e)))
      try {
        const fails = Array.from({ length: times }, (_, i) => i + 2)
        await failOriginals(page, fault, fails)
        await page.evaluate((host) => window.__h.reader('s1-columns', { host, copy: true }), host)
        await countEnds(page)
        await readerLaid(page)
        await waitFor(page, () => window.__h.readers[0].reader.probe().laidPages >= 2)
        const before = await againRead(page)
        modes[seg].switched = true
        // (the original open on the worker made after the failed ones, and the pages laid again)
        await waitFor(
          page,
          (n) => {
            const r = window.__h.readers[0].reader
            return window.__originals > n && r.state().original.s === 'open' && r.probe().laidPages >= 2
          },
          times + 1,
          25_000,
        ).catch(async (e) => {
          throw new Error(`${e.message.split('\n')[0]}: ${JSON.stringify(await againRead(page))}`)
        })
        const st = await againRead(page)
        assert(
          !st.ends && !st.ended && !st.crashed && st.original.s === 'open' && st.layer === 'ready',
          `the end told, or no original open: ${JSON.stringify(st)}`,
        )
        assert(
          st.left === before.left && st.laid === before.laid,
          `before ${JSON.stringify(before)}, after ${JSON.stringify(st)}`,
        )
        assert(
          JSON.stringify(st.failedEnded) === JSON.stringify(fault === 'ctor' ? [] : fails) &&
            st.held.every((n) => n <= 1),
          `failed workers ended ${JSON.stringify(st.failedEnded)} of ${JSON.stringify(fails)}, the reader's held as each was made ${JSON.stringify(st.held)}`,
        )
        // (WebKit's driver gives the failed script's own load as a page error: the browser's, no throw of the reader's)
        const thrown = pageErrors.filter((e) => !e.includes('fault=503'))
        assert(!thrown.length, `page errors: ${JSON.stringify(thrown)}`)
        return { originals: st.originals, laid: st.laid, held: st.held }
      } finally {
        delete modes[seg]
        await context.close()
      }
    },
  )
// (PDF-READER §11.5: the proven source's chunk refused twice, the second time once the pages are laid (LATE: chunk 3 changed on
// both origins, our copy's whole GET held after chunk 2 until then): the layer refused, and the original read again from every
// origin as served, on its third worker, which fails before its first message (its script answered 503). The session's
// original worker has spoken: read again a second on, the file as served on the left, its two pages; never the end)
await check(
  'reader: the original read again after a second mismatch once the pages are laid, its worker lost (503), web: read again as served, never the end',
  async () => {
    const release = Promise.withResolvers()
    Object.assign(lateModes, { hidden: 'changed', ours: 'changed', hold: release.promise })
    const { page, context } = await newPage()
    const pageErrors = []
    page.on('pageerror', (e) => pageErrors.push(String(e)))
    try {
      await failOriginals(page, '503', [3])
      await page.evaluate(
        ([paper, origins]) => window.__h.reader('s1-columns', { host: 'web', paper, origins }),
        [LATE.paper, lateOrigins()],
      )
      await countEnds(page)
      await readerLaid(page)
      const before = await againRead(page)
      release.resolve()
      await waitFor(
        page,
        () => window.__originals > 3 && window.__h.readers[0].reader.state().original.s === 'open',
        undefined,
        25_000,
      ).catch(async (e) => {
        throw new Error(`${e.message.split('\n')[0]}: ${JSON.stringify(await againRead(page))}`)
      })
      await waitFor(page, () => window.__h.readers[0].reader.state().view.sides.left.pages === 2)
      const st = await againRead(page)
      assert(
        !st.ends && !st.ended && !st.crashed && st.original.s === 'open' && !st.original.ours && st.layer === 'refused',
        `the end told, or not read again as served: ${JSON.stringify(st)}`,
      )
      assert(before.laid >= 1 && st.left === 2, `before ${JSON.stringify(before)}, after ${JSON.stringify(st)}`)
      assert(JSON.stringify(st.failedEnded) === '[3]', `failed workers ended ${JSON.stringify(st.failedEnded)}`)
      const thrown = pageErrors.filter((e) => !e.includes('fault=503'))
      assert(!thrown.length, `page errors: ${JSON.stringify(thrown)}`)
      return { originals: st.originals, before: before.laid, left: st.left }
    } finally {
      release.resolve()
      Object.assign(lateModes, { hidden: 'right', ours: 'right', hold: null })
      await context.close()
    }
  },
)
// (PDF-READER §11.5: a state a host has read stays as read once the reader is closed: the sync's availability with it, which
// the panes' release turns off)
await check(
  "reader: a host's state read before a close stays as read after it: the sync available stays so",
  async () => {
    const { page, context, errors } = await newPage()
    try {
      await page.evaluate(() => window.__h.reader('s1-columns', { host: 'ext' }))
      await readerLaid(page)
      await waitFor(page, () => window.__h.readers[0].reader.state().view.sync.available)
      const read = await page.evaluate(async () => {
        const { reader } = window.__h.readers[0]
        const at = reader.state().view.sync.available
        reader.close()
        const now = reader.state().view.sync.available
        await new Promise((f) => setTimeout(f, 300))
        return [at, now, reader.state().view.sync.available]
      })
      assert(!errors.length, errors.join('; '))
      assert(
        read.every(Boolean),
        `the sync available at the close, at once after it, 300 ms on: ${JSON.stringify(read)}`,
      )
      return { read }
    } finally {
      await context.close()
    }
  },
)
await check(
  'reader: close lets everything go, closed before PDF.js is in too; a second reader on the same page goes on',
  async () => {
    // (closed in the task that opened it, before PDF.js's modules are in: once they are, for the reader opened after it on the
    // same page, the closed one has made nothing: no sheet, no pane, no mark, no worker, no timer, no ticket)
    const early = await newPage()
    await early.page.evaluate(async () => {
      await window.__h.reader('s1-columns', { host: 'web', width: '50%', closeAtOnce: true })
      await window.__h.reader('s2-splits', { host: 'web', width: '50%' })
    })
    await readerLaid(early.page, 1)
    const closedEarly = await early.page.evaluate(() => {
      const r = window.__h.readers[0]
      return {
        root: r.root.childElementCount,
        attrs: r.root.getAttributeNames(),
        cls: r.root.className,
        probe: r.reader.probe(),
      }
    })
    await early.context.close()
    assert(!early.errors.length, early.errors.join('; '))
    assert(
      closedEarly.root === 0 &&
        !closedEarly.attrs.some((a) => a.startsWith('data-axt')) &&
        !/axt-/.test(closedEarly.cls),
      `closed before ready: root ${closedEarly.root} children, ${closedEarly.attrs}, class "${closedEarly.cls}"`,
    )
    assert(
      closedEarly.probe.workers === 0 && closedEarly.probe.clockDue === 0 && closedEarly.probe.live === 0,
      `closed before ready ${JSON.stringify(closedEarly.probe)}`,
    )
    const { page, context, errors } = await newPage()
    await page.evaluate(async () => {
      await window.__h.reader('s1-columns', { host: 'web', width: '50%' })
      await window.__h.reader('s2-splits', { host: 'web', width: '50%' })
    })
    await readerLaid(page, 0)
    await readerLaid(page, 1)
    // (each reader's faces in the document, by the reader's number in their family: `axt-<reader>-<face>`)
    const facesOf = () =>
      page.evaluate(() => [
        ...new Set(
          [...document.fonts]
            .map((f) => /^"?axt-(\d+)-/.exec(f.family)?.[1])
            .filter(Boolean)
            .sort(),
        ),
      ])
    // (a page counts as laid at its commit, before its drawing waits for its faces: both readers' faces in first)
    await waitFor(
      page,
      () => new Set([...document.fonts].map((f) => /^"?axt-(\d+)-/.exec(f.family)?.[1]).filter(Boolean)).size === 2,
      null,
      15_000,
    ).catch(() => {})
    const facesBefore = await facesOf()
    await page.evaluate(() => window.__h.readers[0].reader.close())
    await page.waitForTimeout(500)
    const after = await page.evaluate(() => ({
      root: window.__h.readers[0].root.childElementCount,
      attrs: window.__h.readers[0].root.getAttributeNames(),
      a: window.__h.readers[0].reader.probe(),
      b: window.__h.readers[1].reader.probe(),
    }))
    const facesAfter = await facesOf()
    await page.evaluate(() => window.__h.readers[1].reader.do({ do: 'zoomBy', factor: 1.25 }))
    await page.waitForTimeout(700)
    const b2 = await page.evaluate(() => ({
      probe: window.__h.readers[1].reader.probe(),
      state: window.__h.readers[1].reader.state(),
    }))
    await context.close()
    assert(!errors.length, errors.join('; '))
    assert(
      after.root === 0 && !after.attrs.some((a) => a.startsWith('data-axt')),
      `root after close: ${after.root} children, ${after.attrs}`,
    )
    assert(
      after.a.workers === 0 && after.a.clockDue === 0 && after.a.live === 0,
      `left after close ${JSON.stringify(after.a)}`,
    )
    // (the closed reader's faces taken out of the document, the other's kept)
    assert(
      facesBefore.length === 2 && facesAfter.length === 1 && facesBefore.includes(facesAfter[0]),
      `the readers' faces in the document: ${JSON.stringify(facesBefore)} before the close, ${JSON.stringify(facesAfter)} after`,
    )
    assert(
      after.b.workers === 2 && after.b.laidPages > 0 && b2.probe.laidPages > 0 && b2.state.view.scale > 0,
      `the other reader ${JSON.stringify(b2.probe)}`,
    )
    return {
      early: { root: closedEarly.root, workers: closedEarly.probe.workers, live: closedEarly.probe.live },
      a: { workers: after.a.workers, live: after.a.live },
      b: { workers: after.b.workers, laidPages: b2.probe.laidPages },
    }
  },
)

await check(
  'reader: a run our server started again on the rows held (2610.21924v1 after a deploy, staging 2026-11-11) lays no page again: the rows taken again, their end told, the pages as they were',
  async () => {
    const seg = indexOf['s2-splits'].seg
    modes[seg] = { kind: 'again', after: 4000 }
    try {
      const { page, context, errors } = await newPage()
      await page.evaluate(() => window.__h.reader('s2-splits', { host: 'web' }))
      const at = () =>
        page.evaluate(() => {
          const r = window.__h.readers[0].reader
          const marks = window.__h.marks
          return {
            rows: r.state().rows.s,
            laid: r.probe().laidPages,
            lays: r.probe().lays,
            gen: Math.max(0, ...marks.filter((x) => x.what === 'lay').map((x) => x.gen)),
          }
        })
      await waitFor(
        page,
        () => {
          const r = window.__h.readers[0].reader
          return r.state().rows.s === 'complete' && r.probe().laidPages > 0
        },
        null,
        25_000,
      )
      await page.waitForTimeout(500)
      const settled = await at()
      assert(modes[seg].phase === 0, `the run started again before the pages settled: ${JSON.stringify(settled)}`)
      // (the run started again, then done: its rows taken and ended again)
      const t0 = Date.now()
      for (;;) {
        const s = await at()
        if (modes[seg].phase === 2 && s.rows === 'complete') break
        if (Date.now() - t0 > 25_000) throw new Error(`the run started again never ended: ${JSON.stringify(s)}`)
        await page.waitForTimeout(100)
      }
      await page.waitForTimeout(500)
      const after = await at()
      const asked = await page.evaluate(() => window.__h.readers[0].asked.map((a) => a.url))
      await context.close()
      assert(!errors.length, errors.join('; '))
      assert(
        asked.some((u) => u.endsWith(modes[seg].again)),
        `the restated rows not read: ${JSON.stringify(asked)}`,
      )
      assert(
        after.lays === settled.lays && after.gen === settled.gen && after.laid === settled.laid,
        `pages laid again: ${JSON.stringify({ settled, after })}`,
      )
      return { settled, after }
    } finally {
      delete modes[seg]
    }
  },
)
// A settled paper is asked nothing more until the reader's wake (design-performance-2026-11-13 Q9: a settled tab asked once a
// minute, 60 asks an hour): its head answered gone (the paper's objects replaced) asks the document once; an hour of the page's
// clock after that, nothing
await check(
  'reader: a settled paper asked nothing more but on the wake: the head answered gone asks the document once, then an hour of nothing',
  async () => {
    const name = 's2-splits'
    const seg = indexOf[name].seg
    const head = `/api/v2/o/${docs[seg].layer.catalog.path}`
    const { page, context, errors } = await newPage()
    // (the page's clock faked from here, flowing as the real one until the check moves it)
    await page.clock.install()
    let gone = 0
    await context.route(`**${head}`, async (route) => {
      if (gone++ === 0) return route.fulfill({ status: 404, body: '' })
      return route.fallback()
    })
    const from = v2log.length
    const follows = () => v2log.slice(from).filter((x) => x.what === 'follow' && x.seg === seg).length
    await page.evaluate((n) => window.__h.reader(n, { host: 'web' }), name)
    // (the first document, the head answered gone, and the one ask that follows it)
    const t0 = Date.now()
    while (follows() < 2 && Date.now() - t0 < 10_000) await page.waitForTimeout(100)
    await page.waitForTimeout(2000)
    const afterGone = follows()
    // (an hour of the page's clock, the paper settled)
    await page.clock.fastForward('01:00:00')
    await page.waitForTimeout(2000)
    const afterHour = follows()
    await context.close()
    assert(!errors.filter((e) => !/status of 404/.test(e)).length, errors.join('; '))
    assert(
      gone >= 1 && afterGone === 2,
      `follows: ${afterGone} by the head answered gone (asked ${gone} times), 2 wanted`,
    )
    assert(afterHour === afterGone, `follows in an hour of a settled paper: ${afterHour - afterGone}`)
    return { follows: afterHour, headAsked: gone }
  },
)
// A part answered gone after the head was read (#640 review): the layer made again in a directory of its own once the composed
// document is open, as our server replaces a layer and later deletes the old one's objects. A part is read as its page comes
// near, long after the head: the reader that read the old head learns of the new layer only by asking the document again.
// Both hosts: the website's follow settled, waiting for a wake; the extension's none at all (rows made here, the layer final)
for (const host of ['web', 'ext'])
  await check(
    `reader: a part of the layer answered gone once its head was read asks the document once, and the layer our server serves now is laid without a reload (${host}'s host)`,
    async () => {
      if (!siteHas) return { skipped: siteNone }
      const name = 's1-columns'
      const seg = indexOf[name].seg
      modes[seg] = { kind: 'moved', switched: false }
      try {
        const { page, context, errors } = await newPage()
        await page.evaluate(([n, h]) => window.__h.reader(n, { host: h, typeset: true, target: 'de' }), [name, host])
        // (the composed document open over the old layer, then its first part asked: the layer made again, the part gone)
        for (const t0 = Date.now(); !modes[seg].switched && Date.now() - t0 < 30_000; ) await page.waitForTimeout(50)
        assert(modes[seg].switched, 'no part of the first layer asked in 30 s')
        let s = null
        for (const t0 = Date.now(); Date.now() - t0 < 20_000; ) {
          s = await page.evaluate(() => {
            const x = window.__h.readers[0]
            return {
              layer: x.reader.state().layer.s,
              laid: x.reader.probe().laidPages,
              moved: x.asked.filter((a) => a.url.includes('/fx2/')).length,
            }
          })
          if (s.laid > 0 && s.moved > 0) break
          await page.waitForTimeout(100)
        }
        // (settled after it: no more asks of the document)
        await page.waitForTimeout(1500)
        // (counted from the moment the layer was made again, the stand-in's)
        const follows = v2log.slice(modes[seg].from).filter((x) => x.what === 'follow' && x.seg === seg).length
        const gone = modes[seg].gone
        await context.close()
        assert(!errors.filter((e) => !/status of 404/.test(e)).length, errors.join('; '))
        assert(
          s.laid > 0 && s.moved > 0,
          `the layer our server serves now not laid in 20 s: ${JSON.stringify({ ...s, follows, gone })}`,
        )
        assert(follows === 1, `follows after the part answered gone: ${follows}, 1 wanted`)
        return { ...s, follows, gone }
      } finally {
        delete modes[seg]
      }
    },
  )
await check(
  "reader: each composed document keeps its own layout: a newer catalog's pages laid by its layout, the older one's late layout dropped",
  async () => {
    const seg = indexOf['s1-columns'].seg
    modes[seg] = { kind: 'recatalog', switched: false }
    try {
      const { page, context, errors } = await newPage()
      await page.evaluate(() => window.__h.reader('s1-columns', { host: 'web', holdFirstLay: true }))
      // (the first composed document's layout asked, and held; then the server names a newer catalog)
      await waitFor(page, () => window.__h.marks.some((m) => m.what === 'lay-asked' && m.gen === 1), null, 25_000)
      modes[seg].switched = true
      await waitFor(
        page,
        () =>
          window.__h.marks.some((m) => m.what === 'lay' && m.gen === 2) &&
          window.__h.readers[0].reader.probe().laidPages === 2,
        null,
        25_000,
      )
      // (the first layout comes late; then both pages laid again, in another language: a kind of text they have none of lays neither)
      const from = await page.evaluate(() => {
        window.__h.releaseLay()
        return window.__h.marks.length
      })
      await page.waitForTimeout(500)
      await page.evaluate(() => {
        window.__h.readers[0].reader.do({ do: 'set', prefs: { target: 'fr' } })
      })
      await waitFor(page, (n) => window.__h.marks.slice(n).filter((m) => m.what === 'lay').length >= 2, from, 10_000)
      await page.waitForTimeout(500)
      const gens = await page.evaluate(
        (n) =>
          window.__h.marks
            .slice(n)
            .filter((m) => m.what === 'lay')
            .map((m) => m.gen),
        from,
      )
      const probe = await page.evaluate(() => window.__h.readers[0].reader.probe())
      await context.close()
      assert(!errors.length, errors.join('; '))
      assert(
        gens.length > 0 && gens.every((g) => g === 2),
        `the pages laid after the first layout came, by generation: ${JSON.stringify(gens)}`,
      )
      return { laidAgain: gens.length, by: [...new Set(gens)], laidPages: probe.laidPages }
    } finally {
      delete modes[seg]
    }
  },
)

// ---------------------------------------------------------------- stage 5a, deliverable 2 part A: today's behaviours over the stack
// (each check names the rows of lane L4's lists B and A it holds; docs/PDF-READER.md §11.7-§11.11, §17)
const S1 = indexOf['s1-columns'].original,
  SAMPLE = '/api/v2/o/arxiv/2600_00001v1.pdf'
const drawnOn = (page, side, n, key) =>
  waitFor(
    page,
    ([side, n, key]) =>
      window.__h.marks.some(
        (m) => m.what === 'drawn' && m.side === side && m.page === n && (key === null || String(m.key).startsWith(key)),
      ),
    [side, n, key],
  )
const shownKey = (page, n) => page.evaluate((n) => window.__h.panes.right.showing(n), n)

await check(
  'port: the skeleton while no original is drawn, every slot at its size, hidden from AT (B-226)',
  async () => {
    const { page, context, errors } = await newPage()
    await page.evaluate((u) => window.__h.open(u, { borrow: true }), SAMPLE)
    await drawnOn(page, 'right', 1, null)
    const before = await page.evaluate(() => window.__h.panes.right.page(1).getBoundingClientRect().toJSON())
    await page.evaluate(() => window.__h.panes.drop())
    await page.waitForTimeout(300)
    const r = await page.evaluate(() => {
      const p = window.__h.panes,
        s = p.right.page(1)
      return {
        slots: p.right.pages,
        sk: !!s.querySelector('.axt-sk'),
        lines: s.querySelectorAll('.axt-sk-lines').length,
        hidden: s.getAttribute('aria-hidden'),
        box: s.getBoundingClientRect().toJSON(),
        probe: p.right.probe(),
      }
    })
    await context.close()
    assert(!errors.length, errors.join('; '))
    assert(r.slots === 4 && r.sk && r.lines > 0 && r.hidden === 'true', JSON.stringify(r))
    assert(
      Math.abs(r.box.width - before.width) < 0.5 && Math.abs(r.box.height - before.height) < 0.5,
      'the slot resized',
    )
    assert(r.probe.views === 0 && r.probe.skeletons >= 1, JSON.stringify(r.probe))
    return { skeletons: r.probe.skeletons, slots: r.slots }
  },
)

await check(
  "port: a waiting page is the left's own drawing, no second render, no text layer or links of its own; kept by CSS through a zoom until the left draws again; its own page view with the sync off, its text the paper's language (B-006, B-228, B-229, A-332)",
  async () => {
    const { page, context, errors } = await newPage()
    await page.evaluate((u) => window.__h.open(u, { borrow: true }), SAMPLE)
    await drawnOn(page, 'left', 1, null)
    await drawnOn(page, 'right', 1, 'left')
    const r1 = await page.evaluate(() => {
      const p = window.__h.panes,
        s = p.right.page(1)
      const copy = s.querySelector('canvas.axt-slot-copy'),
        src = p.leftViewer.getPageView(0).canvas
      const px = (c, x, y) => [...c.getContext('2d').getImageData(x, y, 1, 1).data]
      const at = [
        [10, 10],
        [Math.floor(src.width / 2), Math.floor(src.height / 3)],
        [src.width - 5, src.height - 5],
      ]
      copy.dataset.tag = 'first'
      return {
        copy: !!copy,
        same:
          !!copy && copy.width === src.width && at.every(([x, y]) => px(copy, x, y).join() === px(src, x, y).join()),
        text: !!s.querySelector('.textLayer'),
        annotations: !!s.querySelector('.annotationLayer'),
        made: p.right.probe().made,
        leftLang: document.querySelector('.axt-pane.left .textLayer')?.getAttribute('lang') ?? null,
        copies: p.right.probe().copies,
      }
    })
    await page.evaluate(() => window.__h.panes.zoomBy(1.25))
    const during = await page.evaluate(() => !!window.__h.panes.right.page(1).querySelector('canvas[data-tag="first"]'))
    await page.waitForTimeout(1000)
    const r2 = await page.evaluate(() => {
      const p = window.__h.panes,
        copy = p.right.page(1).querySelector('canvas.axt-slot-copy')
      return { copies: p.right.probe().copies, width: copy?.width, left: p.leftViewer.getPageView(0).canvas.width }
    })
    await page.evaluate(() => window.__h.panes.setSync(false))
    await drawnOn(page, 'right', 1, 'original')
    await page.waitForTimeout(300)
    const r3 = await page.evaluate(() => {
      const s = window.__h.panes.right.page(1)
      return {
        text: !!s.querySelector('.textLayer'),
        lang: s.querySelector('.textLayer')?.getAttribute('lang') ?? null,
      }
    })
    await context.close()
    assert(!errors.length, errors.join('; '))
    assert(r1.copy && r1.same, `the copy: ${JSON.stringify(r1)}`)
    assert(!r1.text && !r1.annotations && r1.made === 0, `a second drawing: ${JSON.stringify(r1)}`)
    assert(r1.leftLang === 'en', `the left's text layer lang ${r1.leftLang}`)
    assert(during, 'the copy left as the zoom began')
    assert(r2.copies > r1.copies && r2.width === r2.left, `after the zoom: ${JSON.stringify(r2)}`)
    assert(r3.text && r3.lang === 'en', `the sync off: ${JSON.stringify(r3)}`)
    return { copies: r2.copies }
  },
)

await check(
  'port: Glint on near pages waiting for their rows, every value of its look, in shares of the page, gone in the task the page is put in place (B-274-B-283)',
  async () => {
    const { page, context, errors } = await newPage()
    await page.evaluate((u) => window.__h.open(u), S1)
    await page.evaluate(() => window.__h.layer('s1-columns', { rows: 'none' }))
    await waitFor(page, () => (window.__h.marksOf(1)?.count ?? 0) > 0)
    await page.waitForTimeout(150)
    const m = await page.evaluate(() => window.__h.marksOf(1))
    const members = await page.evaluate(
      () =>
        [...window.__h.parts.values()]
          .flatMap((p) => p.flows.flat())
          .filter((x) => x.lines.some((l) => l[0] === 1))
          .filter((x, i, a) => a.findIndex((y) => y.ord === x.ord) === i).length,
    )
    await page.evaluate(() => window.__h.panes.zoomBy(1.25))
    await page.waitForTimeout(900)
    const z = await page.evaluate(() => window.__h.marksOf(1))
    await page.evaluate(() => window.__h.rows.give())
    await laidShown(page, 1)
    const at = await page.evaluate(
      () =>
        window.__h.marks.find((x) => x.what === 'shown' && x.page === 1 && String(x.key).startsWith('laid:')).marksLeft,
    )
    const after = await page.evaluate(() => window.__h.marksOf(1))
    await context.close()
    assert(!errors.length, errors.join('; '))
    assert(m.count === members, `${m.count} marks for ${members} paragraphs`)
    assert(m.ariaHidden === 'true' && m.pointerEvents === 'none', JSON.stringify(m))
    assert(m.delay === '0.3s' && m.fade === '0.4s' && m.run === '3.4s', `timing ${JSON.stringify(m)}`)
    assert(m.angle === '100deg' && /78%/.test(m.light), `look ${m.angle} ${m.light}`)
    assert(m.passes === m.count && m.starts.length === 1, `one light: ${m.passes} passes, starts ${m.starts}`)
    const moved = m.shares
      .flatMap((b, i) => b.map((v, k) => Math.abs(v - z.shares[i][k])))
      .reduce((a, b) => Math.max(a, b), 0)
    assert(moved < 0.002, `a zoom moved a mark by ${moved} of the page`)
    assert(at === 0 && after === null, `marks at the swap ${at}, after ${JSON.stringify(after)}`)
    // (reduced motion: the still veil, no light)
    const r = await newPage()
    await r.page.emulateMedia({ reducedMotion: 'reduce' })
    await r.page.evaluate((u) => window.__h.open(u), S1)
    await r.page.evaluate(() => window.__h.layer('s1-columns', { rows: 'none' }))
    await waitFor(r.page, () => (window.__h.marksOf(1)?.count ?? 0) > 0)
    await r.page.waitForTimeout(450)
    const still = await r.page.evaluate(() => window.__h.marksOf(1))
    await r.context.close()
    assert(!r.errors.length, r.errors.join('; '))
    assert(still.before === 'none' && !/rgba\(0, 0, 0, 0\)|transparent/.test(still.background), JSON.stringify(still))
    return { marks: m.count, still: still.background }
  },
)

await check(
  'port: another target in place: the page laid kept until its commit, muted meanwhile, the left untouched; rows that will not come leave it as it is (B-313-B-316, B-320, B-295, A-286, A-287)',
  async () => {
    const { page, context, errors } = await newPage()
    await page.evaluate((u) => window.__h.open(u), S1)
    await page.evaluate(() => window.__h.layer('s1-columns'))
    await laidShown(page, 1)
    await page.waitForTimeout(300)
    const key1 = await shownKey(page, 1)
    const left0 = await page.evaluate(() => ({
      draws: window.__h.marks.filter((m) => m.what === 'drawn' && m.side === 'left').length,
      top: document.querySelector('.axt-pane.left').scrollTop,
    }))
    const ord = await page.evaluate(() => window.__h.composer.laid(1).members.find((m) => m.state === 'laid').ord)
    await page.evaluate(() => window.__h.retargetLater('xx', 's1-columns'))
    await page.waitForTimeout(400)
    const kept = await page.evaluate(
      ([ord]) => {
        const pt = window.__h.pointOf(1, ord, 'right')
        return {
          key: window.__h.panes.right.showing(1),
          muted: window.__h.composer.muted(1),
          hit: pt ? window.__h.highlight.at('right', pt.x, pt.y) : 'no point',
        }
      },
      [ord],
    )
    await page.evaluate(() => window.__h.rows.give())
    await waitFor(
      page,
      ([k]) => {
        const s = window.__h.panes.right.showing(1)
        return s?.startsWith('laid:') && s !== k
      },
      [key1],
    )
    const key2 = await shownKey(page, 1)
    const muted2 = await page.evaluate(() => window.__h.composer.muted(1))
    await page.evaluate(() => window.__h.retargetLater('yy', 's1-columns'))
    await page.waitForTimeout(200)
    await page.evaluate(() => window.__h.rows.end())
    // (past the time a page waits for its rows, 2 s, composer.ts HOLD_MS, and a fade)
    await page.waitForTimeout(2500)
    const stays = await shownKey(page, 1)
    const left1 = await page.evaluate(() => ({
      draws: window.__h.marks.filter((m) => m.what === 'drawn' && m.side === 'left').length,
      top: document.querySelector('.axt-pane.left').scrollTop,
    }))
    await context.close()
    assert(!errors.length, errors.join('; '))
    assert(kept.key === key1 && kept.muted && kept.hit === null, `kept: ${JSON.stringify(kept)}`)
    assert(key2 !== key1 && !muted2, `the new target's commit: ${key2}, muted ${muted2}`)
    assert(stays === key2, `rows that will not come: ${stays}, not ${key2}`)
    assert(
      left1.draws === left0.draws && left1.top === left0.top,
      `the left touched: ${JSON.stringify([left0, left1])}`,
    )
    return { kept: kept.key, next: key2, stays }
  },
)

await check(
  "port: a laid page's crops drawn again 600 ms after a zoom; its text layers out of layout through the zoom's steps, a selection kept (B-258, B-403, B-404)",
  async () => {
    const { page, context, errors } = await newPage()
    await page.evaluate((u) => window.__h.open(u), S1)
    await page.evaluate(() => window.__h.layer('s1-columns'))
    await laidShown(page, 1)
    await page.waitForTimeout(300)
    const crop = () =>
      page.evaluate(() => {
        const s = window.__h.panes.right.page(1)
        const c = s.querySelector('.axt-over > canvas.axt-crops')
        return c ? c.width : null
      })
    const w0 = await crop()
    // (a selection in the text layer, before the zoom)
    const sel0 = await page.evaluate(() => {
      const span = window.__h.panes.right.page(1).querySelector('.axt-over .textLayer span')
      const r = document.createRange()
      r.selectNodeContents(span)
      getSelection().removeAllRanges()
      getSelection().addRange(r)
      return getSelection().toString()
    })
    await page.evaluate(() => window.__h.panes.zoomBy(1.6))
    const during = await page.evaluate(() => {
      const st = window.__h.panes.right.element
      const tl = window.__h.panes.right.page(1).querySelector('.axt-over .textLayer')
      const sel = getSelection()
      return {
        scaling: st.hasAttribute('data-axt-scaling'),
        display: getComputedStyle(tl).display,
        kept: sel.rangeCount === 1 && tl.contains(sel.getRangeAt(0).startContainer),
      }
    })
    await page.waitForTimeout(500)
    const w1 = await crop()
    await page.waitForTimeout(1100)
    const w2 = await crop()
    const after = await page.evaluate(() => {
      const st = window.__h.panes.right.element
      const tl = window.__h.panes.right.page(1).querySelector('.axt-over .textLayer')
      return {
        scaling: st.hasAttribute('data-axt-scaling'),
        display: getComputedStyle(tl).display,
        sel: getSelection().toString(),
        agains: window.__h.panes.right.probe().agains,
      }
    })
    await context.close()
    assert(!errors.length, errors.join('; '))
    assert(w0 && w1 === w0 && w2 > w0, `the crops: ${w0} → ${w1} (500 ms) → ${w2} (1.6 s)`)
    assert(during.scaling && during.display === 'none' && during.kept, `during: ${JSON.stringify(during)}`)
    assert(!after.scaling && after.display !== 'none' && after.sel === sel0, `after: ${JSON.stringify(after)}`)
    return { crops: [w0, w2], agains: after.agains }
  },
)

await check(
  'port: a laid page far and back is its very drawing, its text layer with it; zoomed while far, drawn again at the new scale; held in place while it holds the focus; a budget of 0 keeps none (B-300, B-268, B-401, B-260, B-025, B-011, B-269)',
  async () => {
    const run = async (keep) => {
      const { page, context, errors } = await newPage({
        viewport: { width: 1400, height: 500 },
        screen: { width: 2560, height: 1600 },
      })
      await page.evaluate(([u, k]) => window.__h.open(u, k === null ? {} : { keepPixels: k }), [S1, keep])
      await page.evaluate(() => window.__h.layer('s1-columns'))
      await laidShown(page, 1)
      await page.evaluate(() => window.__h.panes.zoomTo(2))
      await page.waitForTimeout(1200)
      await page.evaluate(() => {
        const s = window.__h.panes.right.page(1)
        s.querySelector('.axt-slot-view canvas').dataset.tag = 'p1'
        s.querySelector('.axt-over .textLayer').dataset.tag = 'p1'
      })
      const end = () =>
        page.evaluate(() => {
          const c = document.querySelector('.axt-pane.right')
          c.scrollTop = c.scrollHeight
        })
      const top = () => page.evaluate(() => (document.querySelector('.axt-pane.right').scrollTop = 0))
      await end()
      await waitFor(page, () => !window.__h.panes.right.near(1))
      await page.waitForTimeout(200)
      const far = await page.evaluate(() => window.__h.panes.right.probe())
      await top()
      await waitFor(page, () => window.__h.panes.right.near(1))
      await page.waitForTimeout(100)
      const back = await page.evaluate(() => {
        const s = window.__h.panes.right.page(1)
        return {
          canvas: !!s.querySelector('.axt-slot-view canvas[data-tag="p1"]'),
          text: !!s.querySelector('.axt-over .textLayer[data-tag="p1"]'),
          key: window.__h.panes.right.showing(1),
        }
      })
      // (far, a zoom; back: the same drawing, drawn again at the new scale)
      await end()
      await waitFor(page, () => !window.__h.panes.right.near(1))
      const marks0 = await page.evaluate(() => window.__h.marks.length)
      await page.evaluate(() => window.__h.panes.zoomTo(2.4))
      await page.waitForTimeout(800)
      await top()
      await waitFor(page, () => window.__h.panes.right.near(1))
      await page.waitForTimeout(1200)
      const again = await page.evaluate(
        ([m0]) =>
          window.__h.marks
            .slice(m0)
            .filter((m) => m.what === 'drawn' && m.side === 'right' && m.page === 1)
            .map((m) => ({ key: m.key, scale: m.scale })),
        [marks0],
      )
      const dbg = await page.evaluate(() => {
        const s = window.__h.panes.right.page(1)
        const c = s.querySelector('.axt-slot-view canvas')
        return {
          probe: window.__h.panes.right.probe(),
          canvas: c ? [c.width, c.style.width] : null,
          scale: window.__h.panes.scale,
          key: window.__h.panes.right.showing(1),
        }
      })
      // (the focus on a link of page 1 as it goes far: held in place; let go a task after the focus leaves)
      await page.evaluate(() => window.__h.panes.right.page(1).querySelector('a.axt-link')?.focus())
      await end()
      await waitFor(page, () => !window.__h.panes.right.near(1))
      await page.waitForTimeout(150)
      const held = await page.evaluate(() => ({
        focusHeld: window.__h.panes.right.probe().focusHeld,
        active: document.activeElement?.className ?? null,
        drawn: !!window.__h.panes.right.page(1).querySelector('.axt-over'),
      }))
      await page.evaluate(() => document.activeElement?.blur())
      await page.waitForTimeout(100)
      const left = await page.evaluate(() => ({
        focusHeld: window.__h.panes.right.probe().focusHeld,
        body: document.activeElement === document.body,
        kept: window.__h.panes.right.probe().kept,
      }))
      await context.close()
      assert(!errors.length, errors.join('; '))
      return { far, back, again, held, left, dbg }
    }
    const a = await run(null)
    assert(a.far.kept === 1, `kept off the view: ${JSON.stringify(a.far)}`)
    assert(a.back.canvas && a.back.text && String(a.back.key).startsWith('laid:'), `back: ${JSON.stringify(a.back)}`)
    assert(
      a.again.some((m) => String(m.key).startsWith('laid:') && Math.abs(m.scale - 2.4) < 0.01),
      `drawn again at 2.4: ${JSON.stringify(a.again)} ${JSON.stringify(a.dbg)}`,
    )
    assert(a.held.focusHeld === 1 && a.held.active === 'axt-link' && a.held.drawn, `held: ${JSON.stringify(a.held)}`)
    assert(a.left.focusHeld === 0, `let go: ${JSON.stringify(a.left)}`)
    const b = await run(0)
    assert(b.far.kept === 0, `a budget of 0 kept ${b.far.kept}`)
    assert(!b.back.canvas, 'a budget of 0 kept the drawing')
    return { kept: a.far.keptPixels, again: a.again.length, zero: b.far.kept }
  },
)
await check(
  'link previews: one answer to whether a page’s drawing can be read (the stack’s read): a parked page read where it stands and left parked; zoomed while parked, read whole (drawn again where the zoom reset it); a budget of 0: drawn for the read, read, then let go; a read given up lets its drawing go; another content’s key: none; the cost of a far read (ms to the read, device pixels held, held after)',
  async () => {
    const run = async (keep) => {
      const { page, context, errors } = await newPage({
        viewport: { width: 1400, height: 500 },
        screen: { width: 2560, height: 1600 },
      })
      await page.evaluate(([u, k]) => window.__h.open(u, k === null ? {} : { keepPixels: k }), [S1, keep])
      await page.evaluate(() => window.__h.layer('s1-columns'))
      await laidShown(page, 1)
      // (at 2, page 1 goes far once the pane is at its end, as in the check above)
      await page.evaluate(() => window.__h.panes.zoomTo(2))
      await page.waitForTimeout(1200)
      const key = await page.evaluate(() => window.__h.panes.right.showing(1))
      const end = () =>
        page.evaluate(() => {
          const c = document.querySelector('.axt-pane.right')
          c.scrollTop = c.scrollHeight
        })
      await end()
      await waitFor(page, () => !window.__h.panes.right.near(1))
      await page.waitForTimeout(300)
      /** a read of page 1 as a preview makes it: its canvas's pixels, the ms it took, the stack's probe after */
      const read = (k, abort = false) =>
        page.evaluate(
          async ([k, abort]) => {
            const st = window.__h.panes.right
            const ac = new AbortController()
            const t0 = performance.now()
            const p = st.read(1, k, ac.signal, (d) => {
              const c = d.view.div.querySelector('.canvasWrapper canvas')
              return {
                px: c ? c.width * c.height : 0,
                over: !!d.over,
                parked: st.page(1).hasAttribute('data-axt-kept'),
              }
            })
            if (abort) ac.abort()
            const got = await p
            const ms = Math.round(performance.now() - t0)
            await new Promise((r) => setTimeout(r, 300))
            const probe = st.probe()
            return {
              got,
              ms,
              after: { kept: probe.kept, keptPixels: probe.keptPixels, views: probe.views, reads: probe.reads },
              shownKey: st.showing(1),
              drawing: !!st.page(1).querySelector('.axt-slot-view canvas'),
            }
          },
          [k, abort],
        )
      const out = { key }
      out.parked = await read(key)
      if (keep !== 0) {
        await page.evaluate(() => window.__h.panes.zoomTo(2.4))
        await page.waitForTimeout(900)
        out.zoomed = await read(key)
      }
      out.other = await read('laid:no-such-key')
      out.aborted = await read(key, true)
      out.again = await read(key)
      await context.close()
      assert(!errors.length, errors.join('; '))
      return out
    }
    const a = await run(null)
    // (parked: read where it stands, whole, and left parked)
    assert(
      a.parked.got?.px > 0 &&
        a.parked.got.over &&
        a.parked.got.parked &&
        a.parked.after.kept >= 1 &&
        a.parked.after.reads === 0,
      `parked: ${JSON.stringify(a.parked)}`,
    )
    assert(a.zoomed.got?.px > 0 && a.zoomed.after.reads === 0, `zoomed while parked: ${JSON.stringify(a.zoomed)}`)
    assert(a.other.got === null && a.other.ms < 50, `another key: ${JSON.stringify(a.other)}`)
    const b = await run(0)
    // (a budget of 0: drawn for the read, read whole, then let go: nothing held)
    assert(
      b.parked.got?.px > 0 && b.parked.after.kept === 0 && !b.parked.drawing,
      `none kept: ${JSON.stringify(b.parked)}`,
    )
    assert(
      b.aborted.got === null && b.aborted.after.reads === 0 && !b.aborted.drawing,
      `given up: ${JSON.stringify(b.aborted)}`,
    )
    assert(b.again.got?.px > 0 && !b.again.drawing, `asked again: ${JSON.stringify(b.again)}`)
    return {
      parkedMs: a.parked.ms,
      zoomedMs: a.zoomed.ms,
      drawnMs: [b.parked.ms, b.again.ms],
      px: b.parked.got.px,
      keptAfter: [a.parked.after.keptPixels, b.again.after.keptPixels],
    }
  },
)

await check(
  "port: links named by the text under them, the PDF's border, the wash on hover, the ring on focus; a click on one levels nothing; the keyboard's jump takes the focus there (B-336-B-338, B-343, B-344, B-346-B-348, A-383)",
  async () => {
    const { page, context, errors } = await newPage()
    await page.evaluate((u) => window.__h.open(u), S1)
    await page.evaluate(() => window.__h.layer('s1-columns'))
    await laidShown(page, 1)
    await page.waitForTimeout(300)
    const links = await page.evaluate(async () => {
      const s = window.__h.panes.right.page(1)
      const spans = [...s.querySelectorAll('.axt-over .textLayer span')]
      const anns = (await (await window.__h.composed.getPage(1)).getAnnotations()).filter((a) => a.subtype === 'Link')
      return [...s.querySelectorAll('a.axt-link')].map((a) => {
        const r = a.getBoundingClientRect()
        const under = spans
          .filter((x) => {
            const q = x.getBoundingClientRect()
            const cx = q.left + q.width / 2,
              cy = q.top + q.height / 2
            return q.width && cx >= r.left && cx <= r.right && cy >= r.top && cy <= r.bottom
          })
          .map((x) => x.textContent)
          .join(' ')
        const to = a.getAttribute('href')
        const ann = anns.find((x) => (x.url ?? '') === to || (to.startsWith('#') && !x.url))
        return {
          name: a.getAttribute('aria-label'),
          under: under.replace(/\s+/g, ' ').trim(),
          border: a.dataset.axtBorder ?? null,
          pdfBorder: !!(ann && ann.borderStyle?.width > 0 && ann.color),
          href: to,
          rect: r.toJSON(),
        }
      })
    })
    const box = links[0].rect
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
    await page.waitForTimeout(100)
    const wash = await page.evaluate(
      () =>
        getComputedStyle(
          window.__h.panes.right.page(1).querySelector('a.axt-link:hover > .axt-link-box') ?? document.body,
          '::after',
        ).backgroundColor,
    )
    const ring = await page.evaluate(() => {
      const a = window.__h.panes.right.page(1).querySelector('a.axt-link')
      a.focus({ focusVisible: true })
      const b = getComputedStyle(a.querySelector('.axt-link-box'))
      return { width: b.outlineWidth, style: b.outlineStyle }
    })
    // (a click on the link inside the paper: no levelling; the right jumps, the left follows)
    const inner = links.find((l) => l.href.startsWith('#'))
    const line0 = await page.evaluate(() => window.__h.panes.probe().readingLine)
    await page.mouse.click(inner.rect.x + inner.rect.width / 2, inner.rect.y + inner.rect.height / 2)
    await page.waitForTimeout(900)
    const after = await page.evaluate(() => ({
      line: window.__h.panes.probe().readingLine,
      level: window.__h.panes.probe().levelError,
      inView2: window.__h.panes.right.inView(2),
      top: document.querySelector('.axt-pane.right').scrollTop,
    }))
    // (by the keyboard: Enter on the link, the focus at the place jumped to)
    await page.evaluate(() => {
      document.querySelector('.axt-pane.right').scrollTop = 0
    })
    await page.waitForTimeout(400)
    await page.evaluate(() => window.__h.panes.right.page(1).querySelector('a.axt-link[href^="#"]').focus())
    await page.keyboard.press('Enter')
    await page.waitForTimeout(900)
    const focus = await page.evaluate(() => ({
      page: document.activeElement?.dataset?.pageNumber ?? null,
      cls: document.activeElement?.className ?? null,
    }))
    await context.close()
    assert(!errors.length, errors.join('; '))
    for (const l of links) {
      assert(
        l.name && (l.under ? l.name === l.under || l.under.includes(l.name) || l.name.includes(l.under) : true),
        `named ${JSON.stringify(l)}`,
      )
      assert(!!l.border === l.pdfBorder, `border ${JSON.stringify(l)}`)
    }
    // (the band at half its strength, 11 % of the default 22 %, not PDF.js's yellow: link previews' §3.7, PDF-READER §11.9)
    assert(/[/,] 0\.11\)$/.test(wash) && !/255, 255, 0/.test(wash), `the wash ${wash}`)
    assert(ring.width === '2px' && ring.style === 'solid', `the ring ${JSON.stringify(ring)}`)
    assert(after.line === line0, `a click on a link levelled: ${line0} → ${after.line}`)
    // (a document this short ends before page 2 can stand at the top: the jump brings it into view, the left levelled)
    assert(after.inView2 && after.top > 0 && Math.abs(after.level ?? 0) <= 2, `the jump: ${JSON.stringify(after)}`)
    assert(focus.page === '2', `the keyboard's jump: the focus on ${JSON.stringify(focus)}`)
    // (the system's colours in forced colours)
    const fc = await newPage()
    await fc.page.emulateMedia({ forcedColors: 'active' })
    await fc.page.evaluate((u) => window.__h.open(u), S1)
    await fc.page.evaluate(() => window.__h.layer('s1-columns'))
    await laidShown(fc.page, 1)
    const forced = await fc.page.evaluate(() => {
      const a = window.__h.panes.right.page(1).querySelector('a.axt-link')
      a.focus({ focusVisible: true })
      const b = getComputedStyle(a.querySelector('.axt-link-box'))
      return { width: b.outlineWidth, shadow: b.boxShadow }
    })
    await fc.context.close()
    assert(forced.width === '2px' && forced.shadow === 'none', `forced colours ${JSON.stringify(forced)}`)
    return { links: links.map((l) => l.name), wash }
  },
)

await check(
  'port: the highlight: its switch, the right mirroring until laid and drawn again as laid under a resting pointer, a scroll under a still pointer, a click holding nothing, the wash multiplied and screened, through a pinch and the left redrawn (B-409, B-217, B-472, B-478, B-453, B-451, B-411, B-446, B-447, B-136, A-224, B-241, B-448, B-459)',
  async () => {
    const { page, context, errors } = await newPage()
    await page.evaluate((u) => window.__h.open(u), S1)
    await page.evaluate(() => window.__h.layer('s1-columns', { rows: 'none' }))
    await page.waitForTimeout(400)
    const ords = await page.evaluate(() =>
      window.__h.composer
        .page(1)
        .members.map((m) => m.ord)
        .slice(0, 6),
    )
    const lit = () =>
      page.evaluate(() => ({ lit: window.__h.highlight.lit?.id ?? null, bands: window.__h.highlight.bands() }))
    // (off: nothing lit; on: the point lights)
    await page.evaluate(() => window.__h.highlight.setOn(false))
    const p0 = await page.evaluate(([o]) => window.__h.pointOf(1, o, 'right'), [ords[1]])
    await page.mouse.move(p0.x, p0.y)
    await page.waitForTimeout(120)
    const off = await lit()
    await page.evaluate(() => window.__h.highlight.setOn(true))
    await page.mouse.move(p0.x + 1, p0.y)
    await page.waitForTimeout(120)
    const mirrored = await lit()
    // (rows in under the resting pointer: drawn again as laid)
    await page.evaluate(() => window.__h.rows.give())
    await laidShown(page, 1)
    await page.waitForTimeout(250)
    const laid = await lit()
    // (a scroll under the still pointer lights what comes under it: two members of one column, the pane scrolled down by their
    // gap, the pointer on the lower one, then scrolled back up: the upper one comes under it)
    await page.evaluate(() => (document.querySelector('.axt-pane.right').scrollTop = 0))
    await page.waitForTimeout(250)
    const pick = await page.evaluate(() => {
      const c = document.querySelector('.axt-pane.right'),
        cr = c.getBoundingClientRect(),
        max = c.scrollHeight - c.clientHeight
      const pts = window.__h.composer
        .laid(1)
        .members.map((m) => ({ o: m.ord, p: window.__h.pointOf(1, m.ord, 'right') }))
        .filter((x) => x.p && x.p.y > cr.top + 20 && x.p.y < cr.bottom - 20)
      for (const A of pts)
        for (const B of pts)
          if (B.o !== A.o && Math.abs(B.p.x - A.p.x) < 80 && A.p.y - B.p.y > 30 && A.p.y - B.p.y <= max)
            return { A: A.p, a: A.o, B: B.p, b: B.o }
      return null
    })
    assert(pick, 'no two members to scroll between')
    const dy = pick.A.y - pick.B.y
    await page.evaluate(([dy]) => (document.querySelector('.axt-pane.right').scrollTop = dy), [dy])
    await page.waitForTimeout(250)
    await page.mouse.move(pick.A.x, pick.A.y - dy)
    await page.waitForTimeout(150)
    await page.evaluate(() => (document.querySelector('.axt-pane.right').scrollTop = 0))
    await page.waitForTimeout(250)
    const scrolled = {
      ...(await lit()),
      under: await page.evaluate(
        ([x, y]) => window.__h.highlight.at('right', x, y)?.id ?? null,
        [pick.A.x, pick.A.y - dy],
      ),
      a: pick.a,
      b: pick.b,
    }
    await page.evaluate(() => (document.querySelector('.axt-pane.right').scrollTop = 0))
    await page.waitForTimeout(250)
    // (a click holds nothing)
    const pc = await page.evaluate(([o]) => window.__h.pointOf(1, o, 'right'), [ords[1]])
    await page.mouse.click(pc.x, pc.y)
    await page.mouse.move(3, 3)
    await page.waitForTimeout(300)
    const released = await lit()
    // (the wash's blend)
    const blend = await page.evaluate(() => {
      const l = document.querySelector('.axt-pane.right .axt-hl-layer')
      const a = getComputedStyle(l).mixBlendMode
      document.getElementById('root').setAttribute('data-axt-dim', '')
      const b = getComputedStyle(l).mixBlendMode
      document.getElementById('root').removeAttribute('data-axt-dim')
      return [a, b]
    })
    await page.evaluate(() => (document.querySelector('.axt-pane.right').scrollTop = 0))
    await page.waitForTimeout(300)
    // (through a pinch: the band where its unit is, within 0.7 px; the point lights through the preview's transform)
    const q = await page.evaluate(([o]) => window.__h.pointOf(1, o, 'right'), [ords[2]])
    await page.mouse.move(q.x, q.y)
    await page.waitForTimeout(150)
    const share = () =>
      page.evaluate(() => {
        const s = window.__h.panes.right.page(1).getBoundingClientRect()
        const b = document.querySelector('.axt-pane.right .axt-hl-layer > *').getBoundingClientRect()
        return [(b.left - s.left) / s.width, (b.top - s.top) / s.height, b.width / s.width, s.width]
      })
    const s0 = await share()
    await page.evaluate(
      ([x, y]) => {
        for (let i = 0; i < 4; i++) window.__h.panes.pinch('right', 1.05, [x, y])
      },
      [q.x, q.y],
    )
    await page.waitForTimeout(50)
    const s1 = await share()
    const during = await page.evaluate(([x, y]) => window.__h.highlight.at('right', x, y)?.id ?? null, [q.x, q.y])
    await page.waitForTimeout(600)
    // (the left's page redrawn after a zoom keeps its layer: lit with the pointer away from the panes, so that the zoom's scroll
    // brings nothing else under it)
    await page.evaluate(() => {
      for (const c of document.querySelectorAll('.axt-pane')) c.dispatchEvent(new MouseEvent('mouseleave'))
    })
    await page.waitForTimeout(250)
    await page.evaluate(([o]) => window.__h.highlight.light({ id: o, s: -1 }), [ords[2]])
    const gaps = await page.evaluate(async () => {
      window.__h.panes.zoomBy(1.2)
      let missing = 0
      for (let i = 0; i < 24; i++) {
        await new Promise((f) => requestAnimationFrame(f))
        if (!document.querySelector('.axt-pane.left .page[data-page-number="1"] > .axt-hl-layer > *')) missing++
      }
      return missing
    })
    // (a sweep: one look a frame, each look's script)
    const sweep = await page.evaluate(async () => {
      const r = window.__h.panes.right.page(1).getBoundingClientRect()
      const c0 = window.__h.highlight.costs().looks
      let frames = 0
      for (let i = 0; i < 40; i++) {
        for (let k = 0; k < 3; k++)
          document.querySelector('.axt-pane.right').dispatchEvent(
            new MouseEvent('mousemove', {
              clientX: r.left + 40 + i * 10 + k,
              clientY: r.top + 80 + i * 12,
              bubbles: true,
            }),
          )
        await new Promise((f) => requestAnimationFrame(f))
        frames++
      }
      const c = window.__h.highlight.costs()
      const ms = c.ms.slice(-40).sort((a, b) => a - b)
      return { looks: c.looks - c0, frames, p50: ms[Math.floor(ms.length / 2)] }
    })
    await context.close()
    assert(!errors.length, errors.join('; '))
    assert(off.lit === null && off.bands.right === 0, `off lit ${JSON.stringify(off)}`)
    assert(
      mirrored.lit === ords[1] && mirrored.bands.right === mirrored.bands.left,
      `mirrored ${JSON.stringify(mirrored)}`,
    )
    assert(laid.lit === ords[1] && laid.bands.right > 0, `drawn again as laid ${JSON.stringify(laid)}`)
    assert(scrolled.under === scrolled.b && scrolled.lit === scrolled.b, `the scroll lit ${JSON.stringify(scrolled)}`)
    assert(released.lit === null, `a click held ${JSON.stringify(released)}`)
    assert(blend[0] === 'multiply' && blend[1] === 'screen', `the wash ${blend}`)
    assert(
      Math.abs(s1[0] - s0[0]) * s1[3] < 0.7 &&
        Math.abs(s1[1] - s0[1]) * s1[3] < 0.7 &&
        Math.abs(s1[2] - s0[2]) * s1[3] < 0.7,
      `the band in a pinch ${JSON.stringify([s0, s1])}`,
    )
    assert(during === ords[2], `the pointer through the preview lit ${during}`)
    assert(gaps === 0, `the left's band missing ${gaps} frames of the redraw`)
    assert(sweep.looks <= sweep.frames && sweep.p50 <= 0.26, `the sweep ${JSON.stringify(sweep)}`)
    return { sweep }
  },
)

await check('port: the smaller unit lights where two overlap (B-444, s2-splits)', async () => {
  const { page, context, errors } = await newPage()
  await page.evaluate((u) => window.__h.open(u), indexOf['s2-splits'].original)
  await page.evaluate(() => window.__h.layer('s2-splits'))
  await laidShown(page, 1)
  await page.waitForTimeout(300)
  const heads = await page.evaluate(() =>
    window.__h.composer
      .laid(1)
      .members.filter((m) => window.__h.composer.member(m.ord)?.kind === 'heading')
      .map((m) => m.ord),
  )
  const out = []
  for (const side of ['right', 'left'])
    for (const o of heads.slice(1, 5)) {
      const pt = await page.evaluate(([o, s]) => window.__h.pointOf(1, o, s), [o, side])
      if (!pt) continue
      out.push({
        side,
        o,
        hit: await page.evaluate(([s, x, y]) => window.__h.highlight.at(s, x, y)?.id ?? null, [side, pt.x, pt.y]),
      })
    }
  await context.close()
  assert(!errors.length, errors.join('; '))
  assert(out.length && out.every((x) => x.hit === x.o), `hits ${JSON.stringify(out)}`)
  return { heads: out.length }
})

await check(
  "port: the panes: three displays, swapped, the single display's fit at 1060 px, the right alone fitted to its pane, the page told by pagechanging, the sync available once the pages exist (A-022, A-027, A-032, A-145, B-234, B-236)",
  async () => {
    const { page, context, errors } = await newPage()
    await page.evaluate((u) => window.__h.open(u), SAMPLE)
    await drawnOn(page, 'right', 1, null)
    const panesOf = () =>
      page.evaluate(() => {
        const r = (s) => document.querySelector(`.axt-pane.${s}`).getBoundingClientRect()
        const vis = (s) =>
          getComputedStyle(document.querySelector(`.axt-pane.${s}`)).visibility !== 'hidden' &&
          getComputedStyle(document.querySelector(`.axt-pane.${s}`)).display !== 'none' &&
          r(s).width > 0
        return {
          mode: document.getElementById('root').getAttribute('data-axt-pdf-mode'),
          left: vis('left') ? [r('left').left, r('left').width] : null,
          right: vis('right') ? [r('right').left, r('right').width] : null,
          leftPage: window.__h.panes.pageElement('left', 1)?.clientWidth ?? 0,
          rightPage: window.__h.panes.pageElement('right', 1)?.clientWidth ?? 0,
        }
      })
    const bi = await panesOf()
    await page.evaluate(() => window.__h.panes.setSwapped(true))
    const sw = await panesOf()
    await page.evaluate(() => window.__h.panes.setSwapped(false))
    await page.evaluate(() => window.__h.panes.setDisplay('original'))
    await page.waitForTimeout(800)
    const orig = await panesOf()
    await page.evaluate(() => window.__h.panes.setDisplay('translation'))
    await page.waitForTimeout(800)
    const tr = await panesOf()
    await page.evaluate(() => window.__h.panes.setDisplay('bilingual'))
    await page.waitForTimeout(800)
    await page.evaluate(() => window.__h.panes.goToPage('left', 3))
    await page.waitForTimeout(500)
    const told = await page.evaluate(() => ({
      viewer: window.__h.panes.leftViewer.currentPageNumber,
      told: window.__h.marks.filter((m) => m.what === 'page' && m.side === 'left').at(-1)?.page,
      sync: window.__h.marks.filter((m) => m.what === 'sync').map((m) => m.available),
    }))
    await context.close()
    assert(!errors.length, errors.join('; '))
    assert(
      bi.mode === 'bilingual' && bi.left && bi.right && bi.left[0] < bi.right[0],
      `bilingual ${JSON.stringify(bi)}`,
    )
    assert(sw.right[0] < sw.left[0], `swapped ${JSON.stringify(sw)}`)
    assert(orig.mode === 'original' && orig.left && !orig.right, `original ${JSON.stringify(orig)}`)
    assert(Math.abs(orig.leftPage - Math.min(1060, orig.left[1] - 40)) < 2, `the single fit ${JSON.stringify(orig)}`)
    assert(tr.mode === 'translation' && tr.right && !tr.left, `translation ${JSON.stringify(tr)}`)
    assert(Math.abs(tr.rightPage - Math.min(1060, tr.right[1] - 40)) < 2, `the right alone ${JSON.stringify(tr)}`)
    assert(told.viewer === 3 && told.told === 3, `the page told ${JSON.stringify(told)}`)
    assert(told.sync.length && told.sync.at(-1) === true, `the sync ${JSON.stringify(told.sync)}`)
    return { single: orig.leftPage, alone: tr.rightPage }
  },
)

await check(
  "port: the follower: the right by the left's steps on the compositor, levelled at rest (a timer where no scrollend comes); a click levels the same point; a zoom's steps drawn once 400 ms after the last; a zoom and a display keep the reading place (B-008, B-012, B-013, B-014, B-232, B-233, B-235, B-237, B-239, A-029, A-219)",
  async () => {
    const out = {}
    for (const end of ['native', 'timer']) {
      const { page, context, errors } = await newPage()
      await page.evaluate(([u, e]) => window.__h.open(u, { scrollEnd: e }), [SAMPLE, end])
      await drawnOn(page, 'right', 1, null)
      await page.mouse.move(350, 400)
      await page.mouse.wheel(0, 900)
      await page.waitForTimeout(900)
      const rest = await page.evaluate(() => window.__h.panes.probe())
      // (the left drew what its pages show while the right's transform led: PDF.js picks its pages by its own scroll)
      const leftDrawn = await page.evaluate(() => {
        const n = window.__h.panes.pageOf('left')
        return window.__h.panes.leftViewer.getPageView(n - 1)?.renderingState
      })
      out[end] = { level: rest.levelError, compositing: rest.compositing, leftDrawn }
      if (end === 'timer') {
        await context.close()
        assert(!errors.length, errors.join('; '))
        continue
      }
      // (a click levels the same point at the click's height)
      await page.mouse.click(300, 500)
      await page.waitForTimeout(500)
      const click = await page.evaluate(() => {
        const n = window.__h.panes.pageOf('left')
        const a = window.__h.panes.pageElement('left', n).getBoundingClientRect(),
          b = window.__h.panes.pageElement('right', n).getBoundingClientRect()
        return { dy: Math.abs(a.top - b.top), line: window.__h.panes.probe().readingLine }
      })
      // (a zoom's steps: drawn once, after the last)
      const m0 = await page.evaluate(() => window.__h.marks.length)
      const place0 = await page.evaluate(() => window.__h.panes.reading())
      const tLast = await page.evaluate(async () => {
        let at = 0
        for (let i = 0; i < 3; i++) {
          if (i) await new Promise((f) => setTimeout(f, 60))
          window.__h.panes.zoomBy(1.1)
          at = performance.now() - window.__h.t0
        }
        return at
      })
      await page.waitForTimeout(1200)
      const draws = await page.evaluate(
        ([m0]) =>
          window.__h.marks
            .slice(m0)
            .filter((m) => m.what === 'drawn' && m.side === 'right' && m.page === window.__h.panes.pageOf('right'))
            .map((m) => ({ at: m.at, scale: m.scale })),
        [m0],
      )
      const place1 = await page.evaluate(() => ({
        p: window.__h.panes.reading(),
        level: window.__h.panes.probe().levelError,
      }))
      await page.evaluate(() => window.__h.panes.setDisplay('translation'))
      await page.waitForTimeout(800)
      const place2 = await page.evaluate(() => window.__h.panes.reading())
      await context.close()
      assert(!errors.length, errors.join('; '))
      out.click = click
      out.draws = draws
      out.lastStepAt = tLast
      out.places = [place0, place1.p, place2]
      out.zoomLevel = place1.level
    }
    for (const e of ['native', 'timer'])
      assert(Math.abs(out[e].level ?? 99) <= 2 && out[e].leftDrawn === 3, `${e}: ${JSON.stringify(out[e])}`)
    assert(out.native.compositing === true, 'no compositor follower in Chromium')
    assert(out.click.dy <= 1, `the click levelled ${JSON.stringify(out.click)}`)
    const final = out.draws.at(-1)?.scale
    const atFinal = out.draws.filter((d) => d.scale === final)
    assert(
      atFinal.length === 1 && atFinal[0].at >= out.lastStepAt + 380,
      `the steps drawn ${JSON.stringify(out.draws)} after ${out.lastStepAt}`,
    )
    assert(Math.abs(out.zoomLevel ?? 99) <= 2, `levelled after the zoom: ${out.zoomLevel}`)
    const [a, b, c] = out.places
    assert(
      a.page === b.page && Math.abs(a.at - b.at) < 0.03 && a.page === c.page && Math.abs(a.at - c.at) < 0.03,
      `the place ${JSON.stringify(out.places)}`,
    )
    return out
  },
)

await check(
  "port: the pinch: its steps tell nothing, its commit in hundredths, its remainder carried, nothing drawn meanwhile, the point kept on both panes, another input commits it first, the paper's ends kept (A-215-A-218, A-220, A-222, B-027, B-010)",
  async () => {
    const { page, context, errors } = await newPage()
    await page.evaluate((u) => window.__h.open(u), SAMPLE)
    await drawnOn(page, 'right', 1, null)
    await page.evaluate(() => window.__h.panes.zoomTo(1))
    await page.waitForTimeout(800)
    // (the remainder carried: two pinches of 1.004 from 1 commit 1.00 then 1.01)
    const carry = []
    for (let i = 0; i < 2; i++) {
      await page.evaluate(() => {
        const r = document.querySelector('.axt-pane.right').getBoundingClientRect()
        window.__h.panes.pinch('right', 1.004, [r.left + 200, r.top + 200])
      })
      await page.waitForTimeout(450)
      carry.push(await page.evaluate(() => window.__h.panes.scale))
    }
    // (a pinch's steps: nothing told (the scale its commit's alone, in hundredths), nothing made, the point under the pointer kept
    // on both panes)
    const r = await page.evaluate(async () => {
      const p = window.__h.panes,
        c = document.querySelector('.axt-pane.right'),
        cr = c.getBoundingClientRect()
      const x = cr.left + 250,
        y = cr.top + 300
      const pointOf = (side) => {
        const pane = document.querySelector(`.axt-pane.${side}`).getBoundingClientRect()
        const n = p.pageOf(side)
        const el = p.pageElement(side, n).getBoundingClientRect()
        return [n, (pane.left + 250 - el.left) / el.width, (pane.top + 300 - el.top) / el.height]
      }
      const before = { right: pointOf('right'), left: pointOf('left') }
      const m0 = window.__h.marks.length,
        made0 = p.right.probe().made
      for (let i = 0; i < 6; i++) {
        p.pinch('right', 1.07, [x, y])
        await new Promise((f) => requestAnimationFrame(f))
      }
      const made1 = p.right.probe().made
      const scales = window.__h.marks
        .slice(m0)
        .filter((m) => m.what === 'scale')
        .map((m) => m.scale)
      await new Promise((f) => setTimeout(f, 700))
      return {
        before,
        after: { right: pointOf('right'), left: pointOf('left') },
        made: made1 - made0,
        scales,
        committed: p.scale,
        pinching: p.probe().pinching,
      }
    })
    // (another input commits the pinch first)
    const commit = await page.evaluate(() => {
      const p = window.__h.panes,
        cr = document.querySelector('.axt-pane.right').getBoundingClientRect()
      p.pinch('right', 1.1, [cr.left + 100, cr.top + 100])
      const was = p.probe().pinching
      p.zoomBy(1)
      return { was, now: p.probe().pinching }
    })
    await page.waitForTimeout(600)
    // (at the paper's end, a pinch in: the end is the paper's, never an empty foot)
    const foot = await page.evaluate(async () => {
      const p = window.__h.panes,
        c = document.querySelector('.axt-pane.right')
      c.scrollTop = c.scrollHeight
      await new Promise((f) => setTimeout(f, 300))
      const cr = c.getBoundingClientRect()
      for (let i = 0; i < 4; i++) {
        p.pinch('right', 0.9, [cr.left + 200, cr.bottom - 50])
        await new Promise((f) => requestAnimationFrame(f))
      }
      await new Promise((f) => setTimeout(f, 700))
      const last = p.pageElement('right', p.right.pages).getBoundingClientRect()
      return { over: c.scrollTop - (c.scrollHeight - c.clientHeight), gap: cr.bottom - last.bottom }
    })
    await context.close()
    assert(!errors.length, errors.join('; '))
    assert(carry[0] === 1 && carry[1] === 1.01, `the remainder: ${carry}`)
    assert(
      !r.scales.length && Math.round(r.committed * 100) / 100 === r.committed,
      `the steps told ${r.scales}, committed ${r.committed}`,
    )
    assert(r.made === 0 && r.pinching === null, `made during ${r.made}, pinching ${r.pinching}`)
    for (const side of ['right', 'left']) {
      const [n0, x0, y0] = r.before[side],
        [n1, x1, y1] = r.after[side]
      assert(
        n0 === n1 && Math.abs(x0 - x1) < 0.01 && Math.abs(y0 - y1) < 0.01,
        `${side}'s point ${JSON.stringify([r.before[side], r.after[side]])}`,
      )
    }
    assert(commit.was !== null && commit.now === null, `another input ${JSON.stringify(commit)}`)
    assert(foot.over <= 1 && foot.gap >= 0, `the foot ${JSON.stringify(foot)}`)
    return { carry, told: r.scales.length, committed: r.committed }
  },
)

await check(
  "the pinch's wheel is Ctrl's alone: a wheel with Ctrl, ⌘ held beside it or not, is the pinch's own; a wheel with ⌘ held, or ⌘⇧, is the reader's input and commits a pinch under way, as one without (§6.8; macOS's screenshot keys hold ⌘ while a scroll runs, the owner's report of 2026-11-10)",
  async () => {
    const { page, context, errors } = await newPage()
    await page.evaluate((u) => window.__h.open(u), SAMPLE)
    await drawnOn(page, 'right', 1, null)
    const rows = await page.evaluate(() => {
      const p = window.__h.panes,
        c = document.querySelector('.axt-pane.right'),
        cr = c.getBoundingClientRect()
      const out = []
      for (const keys of [
        { ctrlKey: true },
        { ctrlKey: true, metaKey: true },
        { metaKey: true },
        { metaKey: true, shiftKey: true },
      ]) {
        p.pinch('right', 1.05, [cr.left + 200, cr.top + 200])
        c.dispatchEvent(new WheelEvent('wheel', { deltaY: 40, bubbles: true, ...keys }))
        out.push([Object.keys(keys).join('+'), p.probe().pinching !== null])
      }
      return out
    })
    await page.waitForTimeout(600)
    await context.close()
    assert(!errors.length, errors.join('; '))
    assert(
      JSON.stringify(rows.map((r) => r[1])) === JSON.stringify([true, true, false, false]),
      `a pinch under way after each wheel ${JSON.stringify(rows)}`,
    )
    return rows
  },
)

await check(
  "port: the left's internals pinned, its root write quiet, the pages ahead held until the layer's first page or let go (B-149, B-019, B-047, B-050, B-231, B-017)",
  async () => {
    const { page, context, errors } = await newPage({ viewport: { width: 1400, height: 600 } })
    await page.evaluate((u) => window.__h.open(u), SAMPLE)
    await drawnOn(page, 'right', 1, null)
    const pins = await page.evaluate(() => {
      const k = window.__h.kit,
        v = window.__h.panes.leftViewer,
        pv = v.getPageView(0)
      return {
        visible:
          typeof Object.getPrototypeOf(v)._getVisiblePages === 'function' || typeof v._getVisiblePages === 'function',
        renderingState: typeof pv.renderingState === 'number',
        updateVisibleArea: typeof k.viewer.PDFPageView.prototype.updateVisibleArea === 'function',
        detailView: 'detailView' in pv,
        outputScale: 'outputScale' in pv,
        rawDims: !!pv.viewport.rawDims,
        builder: typeof k.viewer.TextLayerBuilder === 'function',
        root: document.documentElement.style.getPropertyValue('--viewer-container-height'),
        held: window.__h.panes.aheadHeld,
      }
    })
    // (at the open: page 2 near the view, not in it, on both panes: neither drawn until the pages ahead are let go)
    await page.waitForTimeout(1200)
    const state = (near) =>
      page.evaluate(
        ([near]) => ({
          right: near.filter((n) =>
            window.__h.marks.some((m) => m.what === 'drawn' && m.side === 'right' && m.page === n),
          ),
          left: near.filter((n) => window.__h.panes.leftViewer.getPageView(n - 1)?.renderingState === 3),
        }),
        [near],
      )
    const near = await page.evaluate(() =>
      [1, 2, 3, 4].filter((n) => window.__h.panes.right.near(n) && !window.__h.panes.right.inView(n)),
    )
    const before = await state(near)
    const held = {
      near,
      drawn: before.right,
      left: before.left,
      held: await page.evaluate(() => window.__h.panes.aheadHeld),
    }
    await page.evaluate(() => window.__h.panes.letAheadGo())
    await page.waitForTimeout(1500)
    const after = await state(near)
    const go = after.right
    await context.close()
    assert(!errors.length, errors.join('; '))
    for (const [k, v] of Object.entries(pins)) if (k !== 'root' && k !== 'held') assert(v === true, `pin ${k}`)
    assert(pins.root === '' && pins.held === true, `the root ${JSON.stringify(pins)}`)
    assert(
      held.near.length && held.drawn.length === 0 && held.left.length === 0 && held.held,
      `held ${JSON.stringify(held)}`,
    )
    assert(
      go.length === held.near.length && after.left.length === held.near.length,
      `let go: ${JSON.stringify(after)} of ${held.near}`,
    )
    return { near: held.near }
  },
)

await check(
  "port: a laid page's text layer paints nothing, one copy for find and assistive technology, the paper's language with the translation's spans the target's, its cost; its commit writes nothing on the root but the overlay's text rendering, once, before any drawing is in place (B-386, B-398, B-400, B-407, A-333, B-023)",
  async () => {
    const { page, context, errors } = await newPage({ dpr: 2 })
    await page.evaluate((u) => window.__h.open(u), S1)
    await page.evaluate(() => {
      window.__h.rootWrites = 0
      // (the text rendering's decision, compose/text-rendering.ts: each write, whether an overlay was in place when it was made;
      // a write after one would restyle a page laid out already, B-023)
      window.__h.textWrites = []
      const seen = (rs) => {
        for (const r of rs)
          if (r.attributeName === 'data-axt-layer-text')
            window.__h.textWrites.push(!!document.querySelector('.axt-pane.right .axt-over'))
          else window.__h.rootWrites++
      }
      new MutationObserver(seen).observe(document.getElementById('root'), { attributes: true })
      new MutationObserver(seen).observe(document.documentElement, { attributes: true })
      return 0
    })
    await page.evaluate(() => window.__h.layer('s1-columns'))
    await laidShown(page, 1)
    const writes = await page.evaluate(() => window.__h.rootWrites)
    const textWrites = await page.evaluate(() => window.__h.textWrites)
    await page.waitForTimeout(400)
    const slot = page.locator('.axt-pane.right .axt-slot[data-page-number="1"] > .axt-slot-view')
    const a = await slot.screenshot({ animations: 'disabled' })
    await page.evaluate(() => {
      for (const t of document.querySelectorAll('.axt-pane.right .axt-over .textLayer')) t.style.visibility = 'hidden'
    })
    const b = await slot.screenshot({ animations: 'disabled' })
    await page.evaluate(() => {
      for (const t of document.querySelectorAll('.axt-pane.right .axt-over .textLayer')) t.style.visibility = ''
    })
    const r = await page.evaluate(() => {
      const s = window.__h.panes.right.page(1)
      const tl = s.querySelector('.axt-over .textLayer'),
        svg = s.querySelector('.axt-over > svg')
      const translated = [...tl.querySelectorAll('span[lang="de"]')].map((x) => x.textContent)
      const word = (translated.find((t) => t.trim().length > 6) ?? '').trim().split(/\s+/)[0]
      getSelection().removeAllRanges()
      const found = window.find(word)
      const at = getSelection().anchorNode?.parentElement?.closest('.textLayer') === tl
      return {
        lang: tl.getAttribute('lang'),
        translated: translated.length,
        svgHidden: svg.getAttribute('aria-hidden'),
        svgSelect: getComputedStyle(svg).userSelect,
        word,
        found,
        at,
        nodes: tl.querySelectorAll('*').length,
        textMs: window.__h.composer.timings().find((t) => t.n === 1)?.textMs ?? null,
      }
    })
    const tree = await page.locator('.axt-pane.right .axt-slot[data-page-number="1"]').ariaSnapshot()
    await context.close()
    assert(!errors.length, errors.join('; '))
    assert(writes === 0, `the commit wrote ${writes} attributes on the root`)
    assert(
      textWrites.length <= 1 && textWrites.every((placed) => !placed),
      `the text rendering written ${JSON.stringify(textWrites)} (true: with a drawing in place)`,
    )
    assert(a.equals(b), 'the text layer changed the paint')
    assert(r.lang === 'en' && r.translated > 0, `langs ${JSON.stringify(r)}`)
    assert(r.svgHidden === 'true' && r.svgSelect === 'none' && r.found && r.at, `one copy ${JSON.stringify(r)}`)
    const times = tree.split(r.word).length - 1
    assert(times === 1, `the word "${r.word}" ${times} times in the accessibility tree`)
    assert(r.nodes <= 2000, `nodes ${r.nodes}`)
    return { nodes: r.nodes, textMs: Math.round(r.textMs * 10) / 10, textWrites: textWrites.length }
  },
)

// ---------------------------------------------------------------- the selection on a laid page (docs/PDF-READER.md §11.11)
/** page-side: each translated character of a laid page's text layer (its spans of the target's language) against the glyph the
 *  overlay's SVG draws of it, along its line, page units: the middle of its box in the layer (the browser's own, a range over it)
 *  less the middle of its glyph's (the drawing's tspan of its text nearest it, getExtentOfChar). The characters measured, those
 *  standing more than a quarter of their em from their glyph (where a find's hit, a drag's end or a touch handle lands on the
 *  neighbour), those of them in a run that draws no character narrower than its advance (`plain`), the largest, the worst four */
function glyphOffsets([n, lang]) {
  const slot = window.__h.panes.right.page(n)
  const tl = slot.querySelector('.axt-over > .textLayer'),
    svg = slot.querySelector('.axt-over > svg')
  const R = tl.getBoundingClientRect()
  const k = svg.viewBox.baseVal.width / R.width
  const tspans = [...svg.querySelectorAll('tspan')]
    .filter((t) => !t.closest('text[transform*="rotate"]') && t.getNumberOfChars() > 0)
    .map((t) => ({ t, s: t.textContent }))
  const used = new Set()
  const range = document.createRange()
  let chars = 0,
    far = 0,
    plain = 0,
    max = 0,
    spans = 0
  const worst = []
  for (const span of tl.querySelectorAll(`span[lang="${lang}"]`)) {
    const text = span.firstChild
    const want = (span.textContent ?? '').replace(/\s+$/, '')
    if (!text || !want) continue
    const left = (span.getBoundingClientRect().left - R.left) * k
    // (the drawn run that holds the span's text, at the place of it nearest the span: a run the layer cuts in pieces is one
    // tspan)
    let c = null
    for (const x of tspans)
      for (let o = x.s.indexOf(want); o >= 0; o = x.s.indexOf(want, o + 1)) {
        if (used.has(`${tspans.indexOf(x)}:${o}`)) continue
        const d = Math.abs(x.t.getStartPositionOfChar(o).x - left)
        if (!c || d < c.d) c = { t: x.t, o, d, key: `${tspans.indexOf(x)}:${o}` }
      }
    if (!c) continue
    used.add(c.key)
    spans++
    // (whether its run draws a character narrower than its advance: a mark compressed inside it, the next character's place
    // short of its advance's end)
    const nc = c.t.getNumberOfChars()
    let squeezed = false
    for (let j = 0; j + 1 < nc && !squeezed; j++)
      squeezed =
        c.t.getStartPositionOfChar(j + 1).x - c.t.getStartPositionOfChar(j).x < c.t.getExtentOfChar(j).width - 0.05
    const em = Number(c.t.getAttribute('font-size'))
    for (let i = 0; i < want.length; i++) {
      const code = want.charCodeAt(i)
      if (/\s/.test(want[i]) || (code >= 0xd800 && code <= 0xdfff)) continue
      range.setStart(text, i)
      range.setEnd(text, i + 1)
      const b = range.getBoundingClientRect()
      const g = c.t.getExtentOfChar(c.o + i)
      const off = ((b.left + b.right) / 2 - R.left) * k - (g.x + g.width / 2)
      chars++
      if (Math.abs(off) > em / 4) far++
      if (Math.abs(off) > em / 4 && !squeezed) plain++
      if (Math.abs(off) > max) max = Math.abs(off)
      worst.push([Math.round(off * 100) / 100, want[i], want.slice(0, 12)])
    }
  }
  worst.sort((a, b) => Math.abs(b[0]) - Math.abs(a[0]))
  return { spans, chars, far, plain, max: Math.round(max * 100) / 100, worst: worst.slice(0, 4) }
}
/** page-side: a range from the `a`-th character of the first translated span of page n's layer that holds several, to the `b`-th
 *  of the first one at least `lines` lines below it, made the selection; the spans' texts and their lines' count */
function selectAcross([n, lang, a, b, lines]) {
  const tl = window.__h.panes.right.page(n).querySelector('.axt-over > .textLayer')
  const spans = [...tl.querySelectorAll(`span[lang="${lang}"]`)].filter((s) => (s.textContent ?? '').trim().length > 6)
  const s0 = spans[0]
  const top0 = s0.getBoundingClientRect().top,
    h = s0.getBoundingClientRect().height
  const s1 = spans.find((s) => s.getBoundingClientRect().top > top0 + (lines - 0.5) * h * 1.1)
  const r = document.createRange()
  r.setStart(s0.firstChild, a)
  r.setEnd(s1.firstChild, b)
  getSelection().removeAllRanges()
  getSelection().addRange(r)
  return { from: s0.textContent, to: s1.textContent, text: getSelection().toString() }
}
const frames = (page, k = 3) =>
  page.evaluate(
    (k) =>
      new Promise((f) => {
        const step = (i) => (i ? requestAnimationFrame(() => step(i - 1)) : f(0))
        step(k)
      }),
    k,
  )
/** page-side: the paint of a selection read from two screenshots of a page's slot, before it (`a`) and with it (`b`), decoded in
 *  the page, against the bands the reader drew (CSS px of the slot, `bands`; `slotW` its width): the device pixels changed outside every band (the
 *  browser's own paint, a line-break mark, a band past its line), and those inside that were the paper's white and are now
 *  anything but the one tint (`tint` multiplied into it, within 3 of each channel: a band over a band, a native paint under
 *  ours) */
async function paintOf([a64, b64, bands, slotW, tint]) {
  const read = async (b64) => {
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))
    const bmp = await createImageBitmap(new Blob([bytes], { type: 'image/png' }))
    const c = new OffscreenCanvas(bmp.width, bmp.height)
    const x = c.getContext('2d')
    x.drawImage(bmp, 0, 0)
    return { w: bmp.width, h: bmp.height, d: x.getImageData(0, 0, bmp.width, bmp.height).data }
  }
  const A = await read(a64),
    B = await read(b64)
  // (device pixels a CSS px, as the shot was taken: Playwright's Firefox shoots at one whatever the device's scale)
  const dpr = A.w / slotW
  const inside = (px, py, m) =>
    bands.some(
      ([x0, y0, x1, y1]) => px >= (x0 - m) * dpr && px < (x1 + m) * dpr && py >= (y0 - m) * dpr && py < (y1 + m) * dpr,
    )
  let outside = 0,
    offTint = 0,
    tinted = 0
  const seen = []
  for (let py = 0; py < A.h; py++)
    for (let px = 0; px < A.w; px++) {
      const i = (py * A.w + px) * 4
      const changed =
        Math.abs(A.d[i] - B.d[i]) > 2 || Math.abs(A.d[i + 1] - B.d[i + 1]) > 2 || Math.abs(A.d[i + 2] - B.d[i + 2]) > 2
      if (!inside(px, py, 0)) {
        if (changed && !inside(px, py, 1)) outside++
        continue
      }
      // (a band's antialiased edge, its device pixel each side, aside)
      if (!inside(px, py, -1 / dpr) || A.d[i] < 250 || A.d[i + 1] < 250 || A.d[i + 2] < 250) continue
      tinted++
      // (the tint over the paper's pixel, multiplied into it as the layer blends, within 3 a channel)
      const off = [0, 1, 2].some((c) => Math.abs(B.d[i + c] - (A.d[i + c] * tint[c]) / 255) > 3)
      if (off) {
        offTint++
        if (seen.length < 4) seen.push([px, py, B.d[i], B.d[i + 1], B.d[i + 2]])
      }
    }
  return { outside, offTint, tinted, seen }
}
const sha = (s) => createHash('sha256').update(s).digest('hex').slice(0, 16)
/** a selection check's shot kept where AXT_SEL_OUT names a directory (the lab's comparison of the look; none by default) */
const selShot = (name, png) => {
  if (process.env.AXT_SEL_OUT) writeFileSync(join(process.env.AXT_SEL_OUT, `${browserName}-${name}.png`), png)
}

await check(
  'compose: a translated span as wide as its run is drawn: every translated character of a laid page within a quarter of its em of its glyph (s1-columns, de; docs/PDF-READER.md §11.11)',
  async () => {
    const { page, context, errors } = await newPage({ dpr: 2 })
    try {
      await page.evaluate((u) => window.__h.open(u), S1)
      await page.evaluate(() => window.__h.layer('s1-columns'))
      await laidShown(page, 1)
      const m = await page.evaluate(glyphOffsets, [1, 'de'])
      assert(!errors.length, errors.join('; '))
      assert(m.chars > 100, `characters measured ${JSON.stringify(m)}`)
      assert(m.far === 0, `characters past a quarter em of their glyph ${JSON.stringify(m)}`)
      return m
    } finally {
      await context.close()
    }
  },
)

await check(
  "compose: a translated span as wide as its run is drawn in the served faces, a bold heading's in its bold face: every translated character of a laid page within a quarter of its em of its glyph (s1-columns laid by the reader's own typesetter in de, the served faces; docs/PDF-READER.md §11.11)",
  async () => {
    if (!siteHas) return { skipped: siteNone }
    const { page, context, errors } = await newPage({ dpr: 2 })
    try {
      await page.evaluate((u) => window.__h.open(u), S1)
      await page.evaluate(() => window.__h.layer('s1-columns', { typeset: true, target: 'de' }))
      await laidShown(page, 1)
      await page.waitForTimeout(400)
      const m = await page.evaluate(glyphOffsets, [1, 'de'])
      // (the bold runs drawn: the heading's, whose spans were laid out and measured in the regular face of its family)
      const bold = await page.evaluate(
        () =>
          [...window.__h.panes.right.page(1).querySelectorAll('.axt-over > svg tspan')].filter(
            (t) => Number(getComputedStyle(t).fontWeight) >= 600,
          ).length,
      )
      assert(!errors.length, errors.join('; '))
      assert(m.chars > 100 && bold > 0, `characters measured ${JSON.stringify({ ...m, bold })}`)
      assert(m.far === 0, `characters past a quarter em of their glyph ${JSON.stringify({ ...m, bold })}`)
      return { ...m, bold }
    } finally {
      await context.close()
    }
  },
)

await check(
  "selection: a laid page's selection painted by the reader, one band a line in the original's tint, the browser's own paint transparent; cleared with it, kept through a zoom step, across pages and panes, its cost (s1-columns, de; docs/PDF-READER.md §11.11)",
  async () => {
    const { page, context, errors } = await newPage({ dpr: 2 })
    try {
      await page.evaluate((u) => window.__h.open(u), S1)
      await page.evaluate(() => window.__h.layer('s1-columns'))
      await laidShown(page, 1)
      await page.waitForTimeout(400)
      const slot = page.locator('.axt-pane.right .axt-slot[data-page-number="1"]')
      const a = await slot.screenshot({ animations: 'disabled' })
      const made = await page.evaluate(selectAcross, [1, 'de', 3, 4, 3])
      await frames(page)
      const sel = await page.evaluate(() => ({
        pages: window.__h.selection?.painted().pages ?? {},
        native: getComputedStyle(
          document.querySelector('.axt-pane.right .axt-over > .textLayer span[lang="de"]'),
          '::selection',
        ).backgroundColor,
        slot: (() => {
          const s = window.__h.panes.right.page(1).getBoundingClientRect()
          const p = window.__h.panes.pageElement('right', 1).getBoundingClientRect()
          return [p.left - s.left, p.top - s.top]
        })(),
        slotW: window.__h.panes.right.page(1).getBoundingClientRect().width,
      }))
      const bands = (sel.pages[1] ?? []).map(([x0, y0, x1, y1]) => [
        x0 + sel.slot[0],
        y0 + sel.slot[1],
        x1 + sel.slot[0],
        y1 + sel.slot[1],
      ])
      const b = await slot.screenshot({ animations: 'disabled' })
      selShot('de-sel', b)
      const paint = await page.evaluate(paintOf, [
        a.toString('base64'),
        b.toString('base64'),
        bands,
        sel.slotW,
        [199, 219, 255],
      ])
      // (bands one a line: no two standing on one line, more than half of the lower's height shared up and down; a heading's
      // band and its paragraph's first line's may touch, painted once as one path)
      const rows = bands.filter(
        (p, i) =>
          !bands.some(
            (q, j) => j < i && Math.min(p[3], q[3]) - Math.max(p[1], q[1]) > Math.min(p[3] - p[1], q[3] - q[1]) / 2,
          ),
      )
      // (a zoom step: drawn again at the new scale, the same boxes of the page)
      await page.evaluate(() => window.__h.panes.zoomBy(1.25))
      await page.waitForTimeout(900)
      await frames(page)
      const zoomed = await page.evaluate(() => window.__h.selection?.painted().pages?.[1] ?? [])
      await page.evaluate(() => window.__h.panes.zoomBy(0.8))
      await page.waitForTimeout(900)
      // (a selection from the left pane's page 1 into the right's: the right's part painted)
      const across = await page.evaluate(() => {
        const left = document.querySelector(
          '.axt-pane.left .page[data-page-number="1"] .textLayer span[role="presentation"]',
        )
        const right = [...window.__h.panes.right.page(1).querySelectorAll('.axt-over > .textLayer span[lang="de"]')].at(
          -1,
        )
        const r = document.createRange()
        r.setStart(left.firstChild, 0)
        r.setEnd(right.firstChild, 2)
        getSelection().removeAllRanges()
        getSelection().addRange(r)
        return !!left && !!right
      })
      await frames(page)
      const panes = await page.evaluate(() => Object.keys(window.__h.selection?.painted().pages ?? {}))
      await page.evaluate(() => getSelection().removeAllRanges())
      await frames(page)
      const cleared = await page.evaluate(() => window.__h.selection?.painted().pages ?? {})
      // (a drag by the pointer across the paragraph: each reading's cost)
      const box = await page.evaluate(() => {
        const spans = [
          ...window.__h.panes.right.page(1).querySelectorAll('.axt-over > .textLayer span[lang="de"]'),
        ].filter((s) => (s.textContent ?? '').trim().length > 6)
        const p = spans[0].getBoundingClientRect(),
          q = spans[Math.min(spans.length - 1, 4)].getBoundingClientRect()
        return [p.left + 2, p.top + p.height / 2, q.right - 2, q.top + q.height / 2]
      })
      const before = await page.evaluate(() => (window.__h.selection?.painted().ms ?? []).length)
      await page.mouse.move(box[0], box[1])
      await page.mouse.down()
      // (60 steps, a frame's time apart: a reading a step, as a reader's drag gives them)
      for (let i = 1; i <= 60; i++) {
        await page.mouse.move(box[0] + ((box[2] - box[0]) * i) / 60, box[1] + ((box[3] - box[1]) * i) / 60)
        await page.waitForTimeout(17)
      }
      await page.mouse.up()
      await frames(page)
      const ms = await page.evaluate((k) => (window.__h.selection?.painted().ms ?? []).slice(k), before)
      const dragged = await page.evaluate(() => (window.__h.selection?.painted().pages?.[1] ?? []).length)
      // (a selection from page 1's last translated span into page 2's first: each laid page near painted its part)
      await page.evaluate(() => window.__h.panes.goToPage('right', 2))
      await laidShown(page, 2)
      await page.waitForTimeout(400)
      const pages = await page.evaluate(() => {
        const spans = (n) => [
          ...window.__h.panes.right.page(n).querySelectorAll('.axt-over > .textLayer span[lang="de"]'),
        ]
        const a = spans(1).at(-1),
          b = spans(2)[0]
        const r = document.createRange()
        r.setStart(a.firstChild, 0)
        r.setEnd(b.firstChild, Math.min(3, b.firstChild.length))
        getSelection().removeAllRanges()
        getSelection().addRange(r)
        return [1, 2].filter((n) => window.__h.panes.right.near(n))
      })
      await frames(page)
      const painted = await page.evaluate(() => Object.keys(window.__h.selection?.painted().pages ?? {}).map(Number))
      await page.evaluate(() => getSelection().removeAllRanges())
      ms.sort((x, y) => x - y)
      assert(!errors.length, errors.join('; '))
      assert(sel.native === 'rgba(0, 0, 0, 0)', `the layer's own selection paint ${sel.native}`)
      assert(
        pages.includes(2) && pages.every((n) => painted.includes(n)),
        `across pages: near ${pages}, painted ${painted}`,
      )
      assert(
        bands.length >= 3 && rows.length === bands.length,
        `bands ${JSON.stringify(bands)} (${made.text.length} chars)`,
      )
      assert(paint.tinted > 1000 && !paint.outside && !paint.offTint, `paint ${JSON.stringify(paint)}`)
      const k = zoomed.length === sel.pages[1].length ? zoomed[0][2] / sel.pages[1][0][2] : 0
      assert(
        Math.abs(k - 1.25) < 0.01,
        `after a zoom step ${JSON.stringify(zoomed[0])} against ${JSON.stringify(sel.pages[1][0])}`,
      )
      assert(across && panes.includes('1'), `from the left into the right: pages painted ${panes}`)
      assert(!Object.keys(cleared).length, `cleared: ${JSON.stringify(cleared)}`)
      assert(dragged > 0 && ms.length >= 10, `the drag: ${dragged} bands, ${ms.length} readings`)
      return {
        bands: bands.length,
        paint,
        zoom: Math.round(k * 1000) / 1000,
        pages: painted,
        drag: { readings: ms.length, p50: ms[ms.length >> 1]?.toFixed(3), max: ms.at(-1)?.toFixed(3) },
      }
    } finally {
      await context.close()
    }
  },
)

await check(
  'selection: a laid page kept off the view and back near has its selection painted again, its drawing the very one kept (s1-columns, de; docs/PDF-READER.md §11.11)',
  async () => {
    const { page, context, errors } = await newPage({
      viewport: { width: 1400, height: 500 },
      screen: { width: 2560, height: 1600 },
    })
    try {
      await page.evaluate((u) => window.__h.open(u), S1)
      await page.evaluate(() => window.__h.layer('s1-columns'))
      await laidShown(page, 1)
      await page.evaluate(() => window.__h.panes.zoomTo(2))
      await page.waitForTimeout(1200)
      await page.evaluate(selectAcross, [1, 'de', 3, 4, 3])
      await frames(page)
      const before = await page.evaluate(() => (window.__h.selection?.painted().pages?.[1] ?? []).length)
      await page.evaluate(() => {
        const c = document.querySelector('.axt-pane.right')
        c.scrollTop = c.scrollHeight
      })
      await waitFor(page, () => !window.__h.panes.right.near(1))
      await page.waitForTimeout(600)
      await frames(page)
      const far = await page.evaluate(() => (window.__h.selection?.painted().pages?.[1] ?? []).length)
      await page.evaluate(() => {
        document.querySelector('.axt-pane.right').scrollTop = 0
      })
      await waitFor(page, () => window.__h.panes.right.near(1))
      await page.waitForTimeout(600)
      await frames(page)
      const back = await page.evaluate(() => ({
        bands: (window.__h.selection?.painted().pages?.[1] ?? []).length,
        text: getSelection().toString().length,
      }))
      const facts = { before, far, back }
      assert(!errors.length, errors.join('; '))
      assert(before >= 3 && back.text > 0 && back.bands === before, JSON.stringify(facts))
      return facts
    } finally {
      await context.close()
    }
  },
)

await check(
  "selection: two passages of one paragraph selected as two ranges (Firefox's Ctrl and a drag) painted each by itself, one band each, no device px tinted between them; the copy as the engine gives it (s1-columns, de; docs/PDF-READER.md §11.11)",
  async () => {
    const { page, context, errors } = await newPage({ dpr: 2 })
    try {
      await page.evaluate((u) => window.__h.open(u), S1)
      await page.evaluate(() => window.__h.layer('s1-columns'))
      await laidShown(page, 1)
      await page.waitForTimeout(400)
      const slot = page.locator('.axt-pane.right .axt-slot[data-page-number="1"]')
      const a = await slot.screenshot({ animations: 'disabled' })
      // (the abstract's first line's characters 4 to 14 and its third line's 3 to 15, two ranges of one selection: the second
      // line between them, and the rest of the first and the third, not selected)
      const made = await page.evaluate(() => {
        const spans = [...window.__h.panes.right.page(1).querySelectorAll('.axt-over > .textLayer span[lang="de"]')]
        const i = spans.findIndex((s) => (s.textContent ?? '').startsWith('Zur ni owt'))
        const [p1, p2, p3] = [spans[i], spans[i + 1], spans[i + 2]]
        const range = (s, a, b) => {
          const r = document.createRange()
          r.setStart(s.firstChild, a)
          r.setEnd(s.firstChild, b)
          return r
        }
        const r1 = range(p1, 4, 14),
          r2 = range(p3, 3, 15)
        const sel = getSelection()
        sel.removeAllRanges()
        sel.addRange(r1)
        sel.addRange(r2)
        const s = window.__h.panes.right.page(1).getBoundingClientRect()
        const rects = [r1, r2].map((r) => {
          const c = r.getBoundingClientRect()
          return [c.left - s.left, c.top - s.top, c.right - s.left, c.bottom - s.top]
        })
        return {
          ranges: sel.rangeCount,
          passages: [r1.toString(), r2.toString()],
          between: p2.textContent,
          copy: sel.toString(),
          rects,
        }
      })
      if (made.ranges < 2) return { skipped: `the engine keeps ${made.ranges} range a selection` }
      await frames(page)
      const sel = await page.evaluate(() => ({
        pages: window.__h.selection?.painted().pages ?? {},
        slot: (() => {
          const s = window.__h.panes.right.page(1).getBoundingClientRect()
          const p = window.__h.panes.pageElement('right', 1).getBoundingClientRect()
          return [p.left - s.left, p.top - s.top]
        })(),
        slotW: window.__h.panes.right.page(1).getBoundingClientRect().width,
      }))
      const bands = (sel.pages[1] ?? []).map(([x0, y0, x1, y1]) => [
        x0 + sel.slot[0],
        y0 + sel.slot[1],
        x1 + sel.slot[0],
        y1 + sel.slot[1],
      ])
      // (each passage's own band: across, its characters' boxes; up and down, the band the reader drew on its line)
      const own = made.rects.map(([x0, y0, x1, y1]) => {
        const b = bands.find((q) => Math.min(q[3], y1) - Math.max(q[1], y0) > 0)
        return b ? [x0, b[1], x1, b[3]] : null
      })
      const b = await slot.screenshot({ animations: 'disabled' })
      selShot('de-two-ranges', b)
      const paint = await page.evaluate(paintOf, [
        a.toString('base64'),
        b.toString('base64'),
        own.filter(Boolean),
        sel.slotW,
        [199, 219, 255],
      ])
      const facts = {
        ranges: made.ranges,
        bands: bands.length,
        own: own.map((o) => !!o),
        outside: paint.outside,
        offTint: paint.offTint,
        tinted: paint.tinted,
        copy: made.copy,
      }
      assert(!errors.length, errors.join('; '))
      assert(own.every(Boolean) && bands.length === 2, JSON.stringify(facts))
      assert(paint.outside === 0 && paint.offTint === 0 && paint.tinted > 0, JSON.stringify(facts))
      assert(
        made.passages.every((p) => made.copy.includes(p)) && !made.copy.includes(made.between.slice(4, 24)),
        JSON.stringify(facts),
      )
      return facts
    } finally {
      await context.close()
    }
  },
)

await check(
  'selection: what the paint does not change on a laid page: the copy, the accessibility tree, the spans, the links over the layer, a double and a triple click, the left pane (s1-columns, de; docs/PDF-READER.md §11.11)',
  async () => {
    const { page, context, errors } = await newPage({ dpr: 2 })
    try {
      await page.evaluate((u) => window.__h.open(u), S1)
      await page.evaluate(() => window.__h.layer('s1-columns'))
      await laidShown(page, 1)
      await page.waitForTimeout(400)
      const r = await page.evaluate(() => {
        const slot = window.__h.panes.right.page(1)
        const tl = slot.querySelector('.axt-over > .textLayer')
        const all = document.createRange()
        all.selectNodeContents(tl)
        getSelection().removeAllRanges()
        getSelection().addRange(all)
        const copy = getSelection().toString()
        // (PDF.js's own copy handler's text, as a copy gives it)
        const data = new DataTransfer()
        const e = new ClipboardEvent('copy', { clipboardData: data, bubbles: true, cancelable: true })
        tl.dispatchEvent(e)
        getSelection().removeAllRanges()
        // (each link's middle reaches the link, over the layer and the selection's paint)
        const links = [...slot.querySelectorAll('a.axt-link > .axt-link-box')]
        const reached = links.filter((b) => {
          const q = b.getBoundingClientRect()
          return (
            document.elementFromPoint(q.left + q.width / 2, q.top + q.height / 2)?.closest('a.axt-link') ===
            b.parentElement
          )
        }).length
        const word = [...tl.querySelectorAll('span[lang="de"]')].find((s) => /\p{L}{6,}/u.test(s.textContent ?? ''))
        const q = word.getBoundingClientRect()
        return {
          copy: copy.length,
          copySha: copy,
          handler: data.getData('text/plain'),
          spans: tl.querySelectorAll('span[role="presentation"]').length,
          links: links.length,
          reached,
          at: [q.left + Math.min(12, q.width / 3), q.top + q.height / 2],
        }
      })
      await page.mouse.dblclick(r.at[0], r.at[1])
      const dbl = await page.evaluate(() => getSelection().toString())
      await page.mouse.click(r.at[0], r.at[1], { clickCount: 3 })
      const triple = await page.evaluate(() => getSelection().toString())
      await page.evaluate(() => getSelection().removeAllRanges())
      const tree = await page.locator('.axt-pane.right .axt-slot[data-page-number="1"]').ariaSnapshot()
      const left = await page.locator('.axt-pane.left .page[data-page-number="1"]').ariaSnapshot()
      // (AXT_SEL_OUT=<dir>: the snapshots written, the lab's to compare between two trees)
      if (process.env.AXT_SEL_OUT) {
        writeFileSync(join(process.env.AXT_SEL_OUT, `${browserName}-de-tree.txt`), tree)
        writeFileSync(join(process.env.AXT_SEL_OUT, `${browserName}-de-left.txt`), left)
      }
      assert(!errors.length, errors.join('; '))
      assert(r.reached === r.links && r.links > 0, `links reached ${r.reached} of ${r.links}`)
      assert(/^\p{L}+$/u.test(dbl.trim()), `a double click selected "${dbl}"`)
      return {
        copy: r.copy,
        copySha: sha(r.copySha),
        handlerSha: sha(r.handler),
        spans: r.spans,
        links: `${r.reached}/${r.links}`,
        dbl: dbl.trim(),
        tripleSha: sha(triple),
        treeSha: sha(tree),
        leftSha: sha(left),
      }
    } finally {
      await context.close()
    }
  },
)

await check(
  "selection: a CJK target's laid page: every translated character within a quarter of its em of its glyph but in a run that compresses a mark inside it (PDF.js's one scale a span), the selection painted one band a line, the copy, the spans and a double click as they were (s1-columns laid by the reader's own typesetter in zh, the served faces; docs/PDF-READER.md §11.11)",
  async () => {
    if (!siteHas) return { skipped: siteNone }
    const { page, context, errors } = await newPage({ dpr: 2 })
    try {
      await page.evaluate(() => {
        document.documentElement.lang = 'zh-CN'
      })
      await page.evaluate((u) => window.__h.open(u), indexOf['s1-columns'].original)
      await page.evaluate(() => window.__h.layer('s1-columns', { typeset: true, target: 'zh' }))
      await laidShown(page, 1)
      await page.waitForTimeout(400)
      const m = await page.evaluate(glyphOffsets, [1, 'zh'])
      const slot = page.locator('.axt-pane.right .axt-slot[data-page-number="1"]')
      const a = await slot.screenshot({ animations: 'disabled' })
      await page.evaluate(selectAcross, [1, 'zh', 2, 3, 3])
      await frames(page)
      const sel = await page.evaluate(() => ({
        pages: window.__h.selection?.painted().pages ?? {},
        slot: (() => {
          const s = window.__h.panes.right.page(1).getBoundingClientRect()
          const p = window.__h.panes.pageElement('right', 1).getBoundingClientRect()
          return [p.left - s.left, p.top - s.top]
        })(),
        slotW: window.__h.panes.right.page(1).getBoundingClientRect().width,
      }))
      const bands = (sel.pages[1] ?? []).map(([x0, y0, x1, y1]) => [
        x0 + sel.slot[0],
        y0 + sel.slot[1],
        x1 + sel.slot[0],
        y1 + sel.slot[1],
      ])
      const b = await slot.screenshot({ animations: 'disabled' })
      selShot('zh-sel', b)
      const paint = await page.evaluate(paintOf, [
        a.toString('base64'),
        b.toString('base64'),
        bands,
        sel.slotW,
        [199, 219, 255],
      ])
      const r = await page.evaluate(() => {
        const tl = window.__h.panes.right.page(1).querySelector('.axt-over > .textLayer')
        const all = document.createRange()
        all.selectNodeContents(tl)
        getSelection().removeAllRanges()
        getSelection().addRange(all)
        const copy = getSelection().toString()
        getSelection().removeAllRanges()
        const word = [...tl.querySelectorAll('span[lang="zh"]')].find((s) =>
          /\p{Script=Han}{4,}/u.test(s.textContent ?? ''),
        )
        const q = word.getBoundingClientRect()
        return {
          copy,
          spans: tl.querySelectorAll('span[role="presentation"]').length,
          at: [q.left + Math.min(15, q.width / 3), q.top + q.height / 2],
        }
      })
      await page.mouse.dblclick(r.at[0], r.at[1])
      const dbl = await page.evaluate(() => getSelection().toString())
      await page.mouse.click(r.at[0], r.at[1], { clickCount: 3 })
      const triple = await page.evaluate(() => getSelection().toString())
      await page.evaluate(() => getSelection().removeAllRanges())
      const tree = await page.locator('.axt-pane.right .axt-slot[data-page-number="1"]').ariaSnapshot()
      const facts = {
        offsets: m,
        bands: bands.length,
        paint,
        copy: r.copy.length,
        copySha: sha(r.copy),
        spans: r.spans,
        dbl,
        tripleSha: sha(triple),
        treeSha: sha(tree),
      }
      assert(!errors.filter((e) => !/status of 404/.test(e)).length, errors.join('; '))
      assert(
        m.chars > 100 && !m.plain && bands.length >= 3 && paint.tinted > 1000 && !paint.outside && !paint.offTint,
        JSON.stringify(facts),
      )
      return facts
    } finally {
      await context.close()
    }
  },
)

/** page-side: the device pixels two screenshots differ in (decoded in the page), and those of them that took a blue hue */
async function changedPx([a64, b64]) {
  const read = async (b64) => {
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))
    const bmp = await createImageBitmap(new Blob([bytes], { type: 'image/png' }))
    const c = new OffscreenCanvas(bmp.width, bmp.height)
    const x = c.getContext('2d')
    x.drawImage(bmp, 0, 0)
    return x.getImageData(0, 0, bmp.width, bmp.height).data
  }
  const A = await read(a64),
    B = await read(b64)
  // (changed; and changed to a hue of the system's selection colour (its blue over its red and green, as forced colours'
  // Highlight is), what a reader sees as selected)
  let changed = 0,
    tinted = 0
  for (let i = 0; i < A.length; i += 4) {
    if (![0, 1, 2].some((c) => Math.abs(A[i + c] - B[i + c]) > 8)) continue
    changed++
    if (B[i + 2] - Math.max(B[i], B[i + 1]) > 16 && !(A[i + 2] - Math.max(A[i], A[i + 1]) > 16)) tinted++
  }
  return { changed, tinted }
}

await check(
  "selection: forced colours: a laid page's bands in the system's selection colour, seen; the original's pages, whose PDF.js selection rendering forced colours take away, painted by the browser in it (s1-columns, de; docs/PDF-READER.md §11.11)",
  async () => {
    const { page, context, errors } = await newPage({ dpr: 2 })
    try {
      await page.emulateMedia({ forcedColors: 'active' })
      await page.evaluate((u) => window.__h.open(u), S1)
      await page.evaluate(() => window.__h.layer('s1-columns'))
      await laidShown(page, 1)
      await page.waitForTimeout(400)
      const right = page.locator('.axt-pane.right .axt-slot[data-page-number="1"]')
      const left = page.locator('.axt-pane.left .page[data-page-number="1"]')
      const r0 = await right.screenshot({ animations: 'disabled' })
      const l0 = await left.screenshot({ animations: 'disabled' })
      await page.evaluate(selectAcross, [1, 'de', 3, 4, 3])
      await frames(page)
      const fill = await page.evaluate(() => {
        const p = document.querySelector('.axt-pane.right .axt-sel > path')
        const probe = document.createElement('div')
        probe.style.cssText = 'forced-color-adjust: none; color: Highlight'
        document.body.append(probe)
        const want = getComputedStyle(probe).color
        probe.remove()
        return {
          fill: p ? getComputedStyle(p).fill : null,
          want,
          forced: matchMedia('(forced-colors: active)').matches,
        }
      })
      const r1 = await right.screenshot({ animations: 'disabled' })
      selShot('forced-right', r1)
      // (a range inside the left's page 1: its text layer is PDF.js's, marked for its selection rendering)
      const leftLayer = await page.evaluate(() => {
        const tl = document.querySelector('.axt-pane.left .page[data-page-number="1"] .textLayer')
        const spans = [...tl.querySelectorAll('span[role="presentation"]')].filter(
          (s) => (s.textContent ?? '').length > 8,
        )
        const r = document.createRange()
        r.setStart(spans[0].firstChild, 0)
        r.setEnd(spans[Math.min(3, spans.length - 1)].firstChild, 4)
        getSelection().removeAllRanges()
        getSelection().addRange(r)
        return { rendering: tl.classList.contains('selectionRendering'), text: getSelection().toString().length }
      })
      await frames(page)
      const l1 = await left.screenshot({ animations: 'disabled' })
      selShot('forced-left', l1)
      await page.evaluate(() => getSelection().removeAllRanges())
      const seenRight = await page.evaluate(changedPx, [r0.toString('base64'), r1.toString('base64')])
      const seenLeft = await page.evaluate(changedPx, [l0.toString('base64'), l1.toString('base64')])
      const facts = { fill, seenRight, seenLeft, leftLayer }
      assert(!errors.length, errors.join('; '))
      assert(fill.forced && fill.fill === fill.want, JSON.stringify(facts))
      assert(seenRight.tinted > 1000 && seenLeft.tinted > 1000 && leftLayer.rendering, JSON.stringify(facts))
      return facts
    } finally {
      await context.close()
    }
  },
)

await check(
  "port: a host's scrollers keep their own .pdfViewer, one a pane, left in place emptied on close (the lane owner's)",
  async () => {
    const { page, context, errors } = await newPage()
    const r = await page.evaluate(async () => {
      const root = document.createElement('div')
      root.style.cssText = 'position:absolute;inset:0'
      const left = document.createElement('div'),
        right = document.createElement('div')
      for (const [el, id] of [
        [left, 'left'],
        [right, 'right'],
      ]) {
        el.className = `viewerContainer axt-pane ${id}`
        el.id = id
        el.append(Object.assign(document.createElement('div'), { className: 'pdfViewer' }))
        root.append(el)
      }
      document.body.append(root)
      window.__h.given = { root, left, right }
      return true
    })
    await page.evaluate(() => window.__h.reader('s1-columns', { host: 'web', panes: window.__h.given }))
    await readerLaid(page)
    const open = await page.evaluate(() => [
      window.__h.given.left.querySelectorAll(':scope > .pdfViewer').length,
      window.__h.given.right.querySelectorAll(':scope > .pdfViewer').length,
      window.__h.given.right.querySelector(':scope > .pdfViewer').children.length,
    ])
    await page.evaluate(() => window.__h.readers[0].reader.close())
    await page.waitForTimeout(500)
    const closed = await page.evaluate(() => [
      window.__h.given.left.querySelectorAll(':scope > .pdfViewer').length,
      window.__h.given.right.querySelectorAll(':scope > .pdfViewer').length,
      window.__h.given.right.querySelector(':scope > .pdfViewer')?.children.length ?? -1,
    ])
    await context.close()
    assert(!errors.length, errors.join('; '))
    assert(r && open[0] === 1 && open[1] === 1 && open[2] > 0, `open ${open}`)
    assert(closed[0] === 1 && closed[1] === 1 && closed[2] === 0, `closed ${closed}`)
    return { open, closed }
  },
)

// ---------------------------------------------------------------- the commit and paint times against the baseline (engine-view-host §9)
const timings = {}
for (const name of checkedNames) {
  for (const rate of [1, 4]) {
    await check(`timing: a laid page's commit and paint at ${rate}x CPU (${name})`, async () => {
      const { page, context, errors } = await newPage()
      const cdp = browserName === 'chromium' ? await context.newCDPSession(page) : null
      const lab = !!fixtures[name].face
      await page.evaluate((u) => window.__h.open(u), indexOf[name].original)
      await waitFor(page, () => window.__h.marks.some((m) => m.what === 'drawn' && m.side === 'right' && m.page === 1))
      if (cdp) await cdp.send('Emulation.setCPUThrottlingRate', { rate })
      await page.evaluate(([n, t]) => window.__h.layer(n, { target: t }), [name, lab ? 'zh' : 'de'])
      const laidPages = await page.evaluate(() =>
        [...window.__h.pages.entries()].filter(([, p]) => p.members.some((m) => m.state === 'laid')).map(([n]) => n),
      )
      for (const n of laidPages.slice(0, 4)) {
        await page.evaluate((n) => window.__h.panes.goToPage('right', n), n)
        await laidShown(page, n)
      }
      const r = await page.evaluate(() => ({
        shown: window.__h.marks.filter((m) => m.what === 'shown' && String(m.key).startsWith('laid:')),
        overlay: window.__h.composer.timings(),
      }))
      if (cdp) await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 })
      await context.close()
      assert(!errors.length, errors.join('; '))
      const rows = r.shown.map((m) => {
        const o = r.overlay.find((x) => x.n === m.page) ?? {}
        return {
          n: m.page,
          commitMs: +(m.swapMs + m.layoutMs).toFixed(1),
          swapMs: +m.swapMs.toFixed(1),
          layoutMs: +m.layoutMs.toFixed(1),
          drawMs: Math.round(m.drawMs),
          overlayMs: Math.round(o.overlayMs ?? 0),
          svgMs: +(o.svgMs ?? 0).toFixed(1),
          cropsMs: Math.round(o.cropsMs ?? 0),
          textMs: Math.round(o.textMs ?? 0),
        }
      })
      timings[`${name}@${rate}x`] = rows
      return rows.slice(0, 4)
    })
  }
}
if (process.env.AXT_TIMINGS_OUT)
  (await import('node:fs')).writeFileSync(process.env.AXT_TIMINGS_OUT, `${JSON.stringify(timings, null, 1)}\n`)

// ---------------------------------------------------------------- readiness: when a laid page can be read and worked with
// The first frame alone is not the reader's wait: a page drawn before it can be found, selected, followed or read aloud has only
// moved the wait. For the right's laid page, the first moment of each, from the page's ask (main.ts readyWatch): its drawing in
// place, the browser's find reaching its first sentence, a drag beginning on it, the sentence highlight each way, its links in
// the Tab order, its text exposed to assistive technology; each then held to what the browser does (readyCheck: the find, the
// highlight's bands, a link's focus; here: a real drag and its copy, the accessibility tree), with whether the page met the
// view at that moment. A moment that never came within READY_MS, or whose act then failed, is a failure.
// Without AXT_READY_OUT the check is the gate: on our own fixtures, at 1x, every moment comes and every act succeeds. With it
// (a file, JSON lines appended), the measurement: AXT_LAB_FIXTURES' papers (else our own) at 1x and 4x CPU, a fresh page cold
// (the first lay of the context) and warm (the layer laid again in it: the faces and PDF.js's pages held; not the HTTP cache,
// which the context's routing turns off (newPage), so every byte is fetched again from the harness's server), the
// opening page and up to READY_JUMPS pages jumped to, each READY_GAP pages past the last (none laid ahead of the ask); `node
// packages/reader/e2e/ready.mjs` sums the lines up and runs two checkouts against each other
const READY_OUT = process.env.AXT_READY_OUT ?? null
const READY_MS = { 1: 10_000, 4: 30_000 }
const READY_JUMPS = 3
const READY_GAP = 6
const READY_WHAT = ['paint', 'find', 'select', 'highlight', 'links', 'reader']
/** page n's readiness: the watch begun with the ask (`ask`, run in the page in the watch's task), its moments waited for,
 *  then each act held to the browser at 1x (the CPU set back to `rate` after) */
async function readyOf(page, cdp, n, rate, ask, arg = null) {
  await page.evaluate(ask, [n, arg])
  const until = Date.now() + READY_MS[rate]
  let state = null
  while (Date.now() < until) {
    state = await page.evaluate(() => window.__h.readyState())
    if (state?.all) break
    await page.waitForTimeout(50)
  }
  // (the left's drawing of the page, asked by the jump, waited for past the right's readiness, to the same deadline: a left
  // still drawing when the right is ready is late, not absent)
  let left = null
  if (state && !state.leftBefore)
    while (Date.now() < until) {
      left = await page.evaluate(() => window.__h.readyLeft())
      if (left !== null) break
      await page.waitForTimeout(50)
    }
  // (read once more: the wait may have ended before its first read; a drawing past the deadline is dropped below)
  if (state && !state.leftBefore && left === null) left = await page.evaluate(() => window.__h.readyLeft())
  const acts = await page.evaluate(() => window.__h.readyCheck())
  state = await page.evaluate(() => window.__h.readyState())
  const more = await page.evaluate(() => window.__h.readyMore())
  if (cdp && rate !== 1) await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 })
  // (the acts at 1x, the rate set back after them whatever they meet: a check that throws leaves no later jump at 1x)
  try {
    // (a drag across the opening's span and its copy, as a reader's mouse and Ctrl+C make them)
    acts.drag = null
    const span = await page.evaluate(() => window.__h.readySpan())
    if (span) acts.drag = false
    if (span?.from != null && span.to > span.from) {
      await page.mouse.move(span.from, span.y)
      await page.mouse.down()
      await page.mouse.move(span.to, span.y, { steps: 4 })
      await page.mouse.up()
      // (the copy the keyboard's own, and what it puts on the clipboard: PDF.js's text layer writes its own text there and stops
      // the event (TextLayerBuilder's copy), so the event is met first, on the window, and its writing read; where nothing
      // writes, the browser copies the selection)
      await page.evaluate(() => {
        window.__h.readyCopied = null
        window.__h.readyCopy = null
        addEventListener(
          'copy',
          (e) => {
            // (the event kept: whether its default, the browser's copy of the selection, was let run is read once it is over)
            window.__h.readyCopy = { e, selection: String(document.getSelection()) }
            const d = e.clipboardData,
              set = d?.setData.bind(d)
            if (d && set)
              d.setData = (type, text) => {
                if (type === 'text/plain') window.__h.readyCopied = text
                set(type, text)
              }
          },
          { capture: true, once: true },
        )
      })
      // (the browser's copy command with the key: a headless browser's key alone runs no editing command)
      const key = {
        key: 'c',
        code: 'KeyC',
        windowsVirtualKeyCode: 67,
        modifiers: process.platform === 'darwin' ? 4 : 2,
      }
      if (cdp) {
        await cdp.send('Input.dispatchKeyEvent', { type: 'keyDown', ...key, commands: ['copy'] })
        await cdp.send('Input.dispatchKeyEvent', { type: 'keyUp', ...key })
      } else await page.keyboard.press('ControlOrMeta+c')
      // (what the copy put on the clipboard: what a handler wrote, else the selection where the browser's own copy ran (the event
      // not cancelled); a cancelled copy that wrote nothing put nothing there)
      const copied = await page.evaluate(() => {
        document.getSelection()?.removeAllRanges()
        const c = window.__h.readyCopy
        return window.__h.readyCopied ?? (c && !c.e.defaultPrevented ? c.selection : null)
      })
      const own = span.text.replace(/\s+/g, ''),
        c = (copied ?? '').replace(/\s+/g, '')
      // (the copy holds the span's text: a stretch of two of its characters, wherever the drag began in it)
      acts.drag = [...own].some((_, k) => k + 2 <= own.length && c.includes(own.slice(k, k + 2)))
    }
    // (the accessibility tree under the page's text layer: its static texts read in order hold the opening; another browser than
    // Chromium has no CDP to read it with: unsupported, said so)
    acts.ax = cdp ? null : 'unsupported'
    if (cdp && state?.target) {
      await page.evaluate((n) => {
        const tl = window.__h.panes.right.page(n)?.querySelector('.axt-over > .textLayer')
        if (tl) tl.dataset.axtReadyProbe = String(n)
      }, n)
      await cdp.send('Accessibility.enable')
      const { root } = await cdp.send('DOM.getDocument', { depth: 0 })
      const { nodeId } = await cdp.send('DOM.querySelector', {
        nodeId: root.nodeId,
        selector: `[data-axt-ready-probe="${n}"]`,
      })
      if (nodeId) {
        const { nodes } = await cdp.send('Accessibility.queryAXTree', { nodeId, role: 'StaticText' })
        const text = nodes
          .filter((x) => !x.ignored)
          .map((x) => x.name?.value ?? '')
          .join('')
          .replace(/\s+/g, '')
        acts.ax = text.includes(state.target.opening)
      } else acts.ax = false
      await cdp.send('Accessibility.disable')
    }
  } finally {
    if (cdp && rate !== 1) await cdp.send('Emulation.setCPUThrottlingRate', { rate })
  }
  // (the links' moment: the first count the watch saw of every anchor the page's link layer is to give)
  const counts = state?.linkCounts ?? []
  const last = counts.at(-1)?.[1] ?? 0
  const full = state?.links > 0 ? counts.find(([, k]) => k === state.links) : null
  const got = { ...(state?.got ?? {}) }
  if (state?.links > 0) got.links = full ? { ms: full[0], inView: full[2] } : null
  // (the left's moment the time of its drawing (its mark), not of the frame that first saw it)
  if (state && !state.leftBefore && left !== null) got.left = { ms: left, inView: got.left?.inView ?? null }
  // (a moment past the deadline did not come: the watch runs on until readyCheck, after the wait has ended)
  for (const [w, m] of Object.entries(got)) if (m && m.ms > READY_MS[rate]) got[w] = null
  // (the overlay's own stages of the page's last drawing, the timing check's: the translation's drawing, the crops, the text)
  const stages = await page.evaluate((n) => window.__h.composer?.timings().findLast((t) => t.n === n) ?? null, n)
  return {
    n,
    got,
    acts,
    links: state?.links ?? 0,
    anchors: last,
    leftBefore: state?.leftBefore ?? null,
    opening: state?.target?.opening ?? null,
    // (the laid pages put in place before this one since its ask, and the served faces read: all told, and since the ask)
    shownBefore: more?.shownBefore ?? null,
    faces: more?.faces ?? null,
    laidHash: more?.laidHash ?? null,
    stages,
  }
}
/** a paper's rounds: cold, then warm (the layer laid again in the same page), each the opening page and the jumps */
async function readyPaper(name, rate, caches) {
  const lab = !!fixtures[name].face
  const { page, context, errors } = await newPage()
  const cdp = browserName === 'chromium' ? await context.newCDPSession(page) : null
  const rows = []
  try {
    await page.evaluate((u) => window.__h.open(u), indexOf[name].original)
    await waitFor(page, () => window.__h.marks.some((m) => m.what === 'drawn' && m.side === 'right' && m.page === 1))
    let jumps = null
    for (const cache of caches) {
      if (cache === 'warm') {
        await page.evaluate(() => window.__h.panes.goToPage('right', 1))
        await page.waitForTimeout(500)
      }
      if (cdp) await cdp.send('Emulation.setCPUThrottlingRate', { rate })
      // (the opening page: asked by the layer's arrival over it; the layer's promise kept, its failure read once it is waited)
      const how = lab ? { target: 'zh', typeset: true, end: true } : { target: 'de' }
      const opened = await readyOf(
        page,
        cdp,
        1,
        rate,
        ([n, [name, how]]) => {
          window.__h.readyWatch(n)
          window.__h.readyLayer = window.__h.layer(name, how).then(
            () => null,
            (e) => String(e),
          )
        },
        [name, how],
      ).catch((e) => ({ n: 1, error: String(e) }))
      // (the layer's promise waited for no longer than a moment is: a layer that never opens is this row's error, not a hang)
      const failed = await page.evaluate(
        (ms) =>
          Promise.race([
            window.__h.readyLayer,
            new Promise((ok) => setTimeout(() => ok(`the layer did not open within ${ms} ms`), ms)),
          ]),
        READY_MS[rate],
      )
      rows.push({ name, rate, cache, kind: 'open', ...opened, ...(failed ? { error: failed } : {}) })
      jumps ??= await page.evaluate(
        ([gap, k]) => {
          const ns = [...window.__h.parts.keys()].sort((a, b) => a - b)
          const out = []
          let last = 1
          for (const n of ns)
            if (n >= last + gap && out.length < k) {
              out.push(n)
              last = n
            }
          return out
        },
        [READY_GAP, READY_JUMPS],
      )
      for (const n of jumps) {
        await page.waitForTimeout(800)
        const r = await readyOf(page, cdp, n, rate, ([n]) => {
          window.__h.readyWatch(n)
          window.__h.panes.goToPage('right', n)
        }).catch((e) => ({ n, error: String(e) }))
        rows.push({ name, rate, cache, kind: 'jump', ...r })
      }
      if (cdp) await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 })
    }
  } finally {
    await context.close()
  }
  return { rows, errors }
}
/** a row's failures: each moment that never came (by the deadline), or whose act failed or was never made (`links` a page
 *  with none: not asked); and the left's drawing of a page it did not hold before the ask, never come */
function readyFailures(r) {
  if (r.error) return [`error ${r.error}`]
  const acts = {
    paint: true,
    find: r.acts?.find,
    select: r.acts?.drag,
    highlight: r.acts?.highlight,
    links: r.acts?.focus,
    reader: r.acts?.ax,
  }
  return [
    ...READY_WHAT.filter((w) => !(w === 'links' && !r.links)).flatMap((w) =>
      !r.got[w]
        ? [`${w} never`]
        : acts[w] === false
          ? [`${w} failed`]
          : acts[w] !== true && acts[w] !== 'unsupported'
            ? [`${w} not checked`]
            : [],
    ),
    ...(r.leftBefore === false && !r.got.left ? ['left never'] : []),
  ]
}
if (!READY_OUT)
  for (const name of ['s1-columns', 's5-links'].filter((n) => checkedNames.includes(n)))
    await check(
      `ready: a laid page drawn, found, selected, lit, its links reached and read aloud, at 1x (${name})`,
      async () => {
        const { rows, errors } = await readyPaper(name, 1, ['cold'])
        assert(!errors.length, errors.join('; '))
        const bad = rows.flatMap((r) => readyFailures(r).map((f) => `page ${r.n}: ${f}`))
        assert(!bad.length, bad.join('; '))
        return rows.map((r) => ({
          n: r.n,
          ...Object.fromEntries(READY_WHAT.map((w) => [w, r.got[w] ? Math.round(r.got[w].ms) : null])),
        }))
      },
    )
// (a rate other than 1x only where CDP sets it: another browser's rows would be 1x under a 4x name)
else
  for (const name of labFixtures.length ? labFixtures : checkedNames)
    for (const rate of browserName === 'chromium' ? [1, 4] : [1])
      await check(`ready: the readiness of laid pages at ${rate}x CPU, cold and warm (${name})`, async () => {
        const { rows, errors } = await readyPaper(name, rate, ['cold', 'warm'])
        const at = new Date().toISOString()
        // (the browser's errors of the paper's run beside each row: ready.mjs counts such a row failed and pairs none of it)
        for (const r of rows)
          writeFileSync(READY_OUT, `${JSON.stringify({ at, ...r, failures: readyFailures(r), errors })}\n`, {
            flag: 'a',
          })
        return {
          pages: rows.length,
          failures: rows.reduce((a, r) => a + readyFailures(r).length, 0),
          errors: errors.length,
        }
      })

// ---------------------------------------------------------------- the memory and paint of the two ways out of the residue
const ways = {}
for (const name of checkedNames.filter((n) => fixtures[n].face)) {
  await check(
    `ways: memory and paint, (a) pages not laid from the original, (b) both panes the composed document (${name})`,
    async () => {
      const out = {}
      for (const way of ['a', 'b']) {
        const { page, context, errors } = await newPage()
        await page.evaluate((u) => window.__h.open(u), indexOf[name].original)
        await waitFor(page, () =>
          window.__h.marks.some((m) => m.what === 'drawn' && m.side === 'right' && m.page === 1),
        )
        await page.evaluate(
          ([n, u]) => window.__h.layer(n, { target: 'zh', unlaid: u }),
          [name, way === 'b' ? 'composed' : 'original'],
        )
        await page.waitForTimeout(500)
        const re = way === 'b' ? await page.evaluate(() => window.__h.toComposed()) : null
        const w = await page.evaluate(() => window.__h.walk())
        await page.waitForTimeout(500)
        const mem = await processMiB()
        const draws = await page.evaluate(() => window.__h.marks.filter((m) => m.what === 'drawn').length)
        await context.close()
        assert(!errors.length, errors.join('; '))
        out[way] = { ...mem, walkMs: w.walkMs, draws, reopenMs: re?.reopenMs ?? null, views: w.probe['right.views'] }
      }
      ways[name] = out
      return out
    },
  )
}
if (process.env.AXT_WAYS_OUT)
  (await import('node:fs')).writeFileSync(process.env.AXT_WAYS_OUT, `${JSON.stringify(ways, null, 1)}\n`)

// ---------------------------------------------------------------- deliverable 7: the stack under the left, against PDF.js's viewer
const leftRuns = {}
const leftPapers = [
  ['2600.00001v1', '/api/v2/o/arxiv/2600_00001v1.pdf'],
  ...Object.entries(indexOf)
    .filter(([n]) => fixtures[n].face && !fixtures[n].groupsOnly)
    .map(([n, x]) => [n, x.original]),
  ...(process.env.AXT_PAPER ? [['lab', '/api/v2/o/arxiv/lab.pdf']] : []),
]
for (const [label, url] of leftPapers) {
  await check(
    `left: the stack against PDF.js's viewer, first paint, a scroll trace, memory, behaviours (${label})`,
    async () => {
      const runs = []
      for (const kind of ['viewer', 'stack', 'stack', 'viewer']) {
        const { page, context, errors } = await newPage()
        await page.evaluate(([u, k]) => window.__h.single(u, k), [url, kind])
        await waitFor(page, () => window.__h.one.drawn.some((d) => d.n === 1), undefined, 20_000)
        const first = await page.evaluate(() => window.__h.one.drawn.find((d) => d.n === 1).at)
        await page.waitForTimeout(800)
        const behaviours = await page.evaluate(() => window.__h.behaviours())
        const trace = await page.evaluate(() => window.__h.scrollTrace(4000, 40))
        await page.waitForTimeout(800)
        const mib = await processMiB()
        await context.close()
        assert(!errors.length, errors.join('; '))
        runs.push({
          kind,
          firstPaintMs: Math.round(first),
          ...trace,
          renderer: mib?.renderer ?? null,
          gpu: mib?.gpu ?? null,
          ...behaviours,
        })
      }
      leftRuns[label] = runs
      const of = (k) => runs.filter((r) => r.kind === k)
      const avg = (xs, f) => Math.round((xs.reduce((a, x) => a + (f(x) ?? 0), 0) / xs.length) * 10) / 10
      const sum = Object.fromEntries(
        ['viewer', 'stack'].map((k) => [
          k,
          {
            firstPaintMs: avg(of(k), (r) => r.firstPaintMs),
            p95: avg(of(k), (r) => r.p95),
            over50: avg(of(k), (r) => r.over50),
            drawn: avg(of(k), (r) => r.drawn),
            renderer: avg(of(k), (r) => r.renderer),
            gpu: avg(of(k), (r) => r.gpu),
            textPages: of(k)[0].textPages,
            selectionAcross: of(k)[0].selectionAcross > 0,
            anchors: of(k)[0].anchors,
          },
        ]),
      )
      return sum
    },
  )
}
if (process.env.AXT_LEFT_OUT)
  (await import('node:fs')).writeFileSync(process.env.AXT_LEFT_OUT, `${JSON.stringify(leftRuns, null, 1)}\n`)

// ---------------------------------------------------------------- I1 and the split residue (lane L1's finding 2), both ways out
const residues = {}
for (const name of checkedNames) {
  await check(`I1: all groups on is arXiv's page, the split residue measured (${name})`, async () => {
    const { page, context, errors } = await newPage({ dpr: 2 })
    const lab = !!fixtures[name].face
    await page.evaluate((u) => window.__h.open(u), indexOf[name].original)
    await page.evaluate(([n, t]) => window.__h.layer(n, { target: t, rows: 'none' }), [name, lab ? 'zh' : 'de'])
    const r = await page.evaluate(() => window.__h.residue({ scale: 1.5 }))
    await context.close()
    assert(!errors.length, errors.join('; '))
    const P = r.pages
    const sum = (f) => P.reduce((a, x) => a + f(x), 0)
    const pix = sum((x) => x.pixels)
    const allPages = P.filter((x) => x.all.px > x.self.px),
      laidRows = P.filter((x) => x.laid)
    const summary = {
      pages: P.length,
      self: { pagesTouched: P.filter((x) => x.self.px).length, px: sum((x) => x.self.px) },
      b: {
        pagesTouched: allPages.length,
        px: sum((x) => x.all.px),
        share: +((sum((x) => x.all.px) / pix) * 100).toFixed(5),
        maxDelta: Math.max(0, ...P.map((x) => x.all.max)),
      },
      a: {
        laidPages: laidRows.length,
        pagesTouched: laidRows.filter((x) => x.laid.px > x.self.px).length,
        px: sum((x) => x.laid?.px ?? 0),
        maxDelta: Math.max(0, ...laidRows.map((x) => x.laid.max)),
      },
      msA: sum((x) => x.msA),
      msW: sum((x) => x.msW),
    }
    residues[name] = { summary, pages: P }
    // (our own papers: every pixel of all groups on is arXiv's, but where the canvas differs from itself)
    if (!lab)
      assert(
        allPages.length === 0,
        `all groups on differs from arXiv's page on pages ${allPages.map((x) => x.n).join(', ')}`,
      )
    return summary
  })
}
if (process.env.AXT_RESIDUE_OUT)
  (await import('node:fs')).writeFileSync(process.env.AXT_RESIDUE_OUT, `${JSON.stringify(residues, null, 1)}\n`)

// ---------------------------------------------------------------- I2: a group turned off in the reader's canvas
/** I2's verdict over the pages a check read (main.ts groupsOff): judged, the groups whose off state changed a neighbour's pixel,
 *  left some of their own ink drawn, or whose stated ink holds a text item no group of ours holds; reported, the groups whose
 *  own ink stands past the layer's statement of it */
function i2Of(pages) {
  const rows = pages.flatMap((p) => p.rows.map((r) => ({ ...r, n: p.n })))
  const at = (r, k) => (r[`${k}At`] ? ` at ${JSON.stringify(r[`${k}At`])}` : '')
  return {
    pages: pages.length,
    groups: rows.length,
    renders: pages.reduce((a, p) => a + p.renders, 0),
    ms: pages.reduce((a, p) => a + p.ms, 0),
    hidingNothing: rows.filter((r) => r.changed === 0).length,
    beyond: rows.filter((r) => r.beyond > 0).map((r) => `p${r.n} ${r.name} ${r.beyond} px${at(r, 'beyond')}`),
    judged: [
      ...rows
        .filter((r) => r.neighbour > 0)
        .map((r) => `p${r.n} ${r.name}: ${r.neighbour} px of a neighbour changed${at(r, 'neighbour')}`),
      ...rows
        .filter((r) => r.shown > 0)
        .map((r) => `p${r.n} ${r.name}: ${r.shown} px of its own ink left drawn${at(r, 'shown')}`),
      ...rows
        .filter((r) => r.unheld > 0)
        .map(
          (r) => `p${r.n} ${r.name}: ${r.unheld} text items in its stated ink that no group holds${at(r, 'unheld')}`,
        ),
    ],
  }
}
/** paper `name`'s original opened and its layer read with no composer, then its pages `pages` (every one where none) turned off
 *  group by group in the right's own page view */
async function groupsRead(name, pages = null) {
  const { page, context, errors } = await newPage({ dpr: 2 })
  try {
    await page.evaluate((u) => window.__h.open(u), indexOf[name].original)
    const total = await page.evaluate((n) => window.__h.openLayer(n).then((x) => x.head.paper.pages), name)
    const out = []
    for (const n of pages ?? Array.from({ length: total }, (_, i) => i + 1)) {
      await page.evaluate((n) => window.__h.panes.goToPage('right', n), n)
      await waitFor(
        page,
        (n) => window.__h.marks.some((m) => m.what === 'drawn' && m.side === 'right' && m.page === n),
        n,
        30_000,
      )
      const r = await page.evaluate(
        ([n, crops]) => window.__h.groupsOff(n, { crops }),
        [n, !!process.env.AXT_GROUPS_OUT],
      )
      // (AXT_GROUPS_OUT: each crop beside it, a PNG, and out of the record)
      for (const x of r.rows)
        if (x.crops) {
          const { writeFileSync } = await import('node:fs')
          for (const [k, url] of Object.entries(x.crops))
            writeFileSync(
              `${process.env.AXT_GROUPS_OUT}-${name}-p${n}-${x.name.replace(/[:.]/g, '_')}-${k}.png`,
              Buffer.from(url.split(',')[1], 'base64'),
            )
          delete x.crops
        }
      out.push(r)
    }
    assert(!errors.length, errors.join('; '))
    return out
  } finally {
    await context.close()
  }
}
const groupsOut = {}
const i2Title = (what) =>
  `I2: each group turned off in the reader's canvas hides exactly its ink, no neighbour's pixel changing, none of its own left drawn, no mark of its stated ink outside every group (${what})`
const i2Check = (name, pages) => async () => {
  const read = await groupsRead(name, pages)
  groupsOut[`${name}${pages ? ` p${pages.join(',')}` : ''}`] = read
  const v = i2Of(read)
  assert(!v.judged.length, v.judged.slice(0, 6).join('; '))
  return { ...v, judged: 0, beyond: v.beyond.length, beyondFirst: v.beyond.slice(0, 3) }
}
for (const name of checkedNames.filter((n) => existsSync(join(FIX, n))))
  await check(i2Title(`${name}, every page`), i2Check(name, null))
for (const id of new Set(groupPages.map(([id]) => id))) {
  const pages = groupPages.filter(([x]) => x === id).map(([, n]) => n)
  await check(i2Title(`${id}, p${pages.join(', p')}`), i2Check(id, pages))
}
if (process.env.AXT_GROUPS_OUT)
  (await import('node:fs')).writeFileSync(process.env.AXT_GROUPS_OUT, `${JSON.stringify(groupsOut, null, 1)}\n`)

// ---------------------------------------------------------------- I7 at the reader's seam; I8 on the typesetter's pages
/** fixture `name` laid by the reader's own typesetter (layer's `typeset`, its rows given and ended at once), every page brought
 *  into view and committed in turn: at each, I7 at the seam (main.ts sameBoxes) and, once its drawing is in place, its text
 *  layer's reading against the one the composer's text module makes of the same Page in Node, and the I8 judge's */
const seams = {}
async function seamWalk(name) {
  if (seams[name]) return seams[name]
  const target = fixtures[name].face ? 'zh' : 'de'
  const seed = SEED === 'i7-unlit' ? 'unlit' : SEED === 'i7-wide' ? 'wide' : null
  const { page, context, errors } = await newPage({ dpr: 2 })
  try {
    await page.evaluate((u) => window.__h.open(u), indexOf[name].original)
    const pages = await page.evaluate(
      ([n, t]) => window.__h.layer(n, { typeset: true, target: t, end: true }).then(() => window.__h.head.paper.pages),
      [name, target],
    )
    const out = { target, pages, i7: [], readings: [] }
    for (let n = 1; n <= pages; n++) {
      await page.evaluate((n) => window.__h.panes.goToPage('right', n), n)
      await waitFor(page, (n) => !!window.__h.composer.laid(n) || window.__h.composer.settled(n), n, 60_000)
      const r = await page.evaluate(([n, s]) => window.__h.sameBoxes(n, s ? { seed: s } : {}), [n, seed])
      if (!r) continue
      out.i7.push(r)
      if (!r.laid) continue
      await laidShown(page, n)
      const reading = await page.evaluate((n) => window.__h.readingOf(n), n)
      if (!reading) {
        out.readings.push({ n, none: true })
        continue
      }
      const node = await nodeReadingOf(name, n, reading.page)
      const leaves = SEED === 'i8-reverse' ? [...reading.leaves].reverse() : reading.leaves
      out.readings.push({
        n,
        same: plainText(reading.leaves) === plainText(node.leaves),
        exact: reading.leaves.join('') === node.leaves.join(''),
        ...orderOf(leaves, reading.page, node.members, node.entries),
      })
    }
    out.errors = errors.filter((e) => !/status of 404/.test(e))
    seams[name] = out
    return out
  } finally {
    await context.close()
  }
}
for (const name of checkedNames) {
  await check(
    `I7: a laid unit's boxes the left pane lights are the boxes the right hides and keeps, at the reader's seam (the committed Page's lit boxes against the groups the right's page view draws off and the layer's statement of their ink, within the part's rounding), every page laid (${name}, the reader's own typesetter)`,
    async () => {
      if (!siteHas) return { skipped: siteNone }
      const w = await seamWalk(name)
      assert(!w.errors.length, w.errors.join('; '))
      const differ = w.i7.flatMap((p) => p.differ.map((d) => ({ n: p.n, ...d })))
      const sum = (k) => w.i7.reduce((a, p) => a + p[k], 0)
      const out = {
        pages: w.pages,
        laidPages: w.i7.filter((p) => p.laid).length,
        members: sum('laid'),
        mirrored: sum('mirrored'),
        turned: sum('turned'),
        litBoxes: sum('boxes'),
        hiddenBoxes: sum('hidden'),
        differ: differ.length,
      }
      if (process.env.AXT_SEAMS_OUT)
        (await import('node:fs')).writeFileSync(
          `${process.env.AXT_SEAMS_OUT}-${name}.json`,
          `${JSON.stringify({ ...out, differ }, null, 1)}\n`,
        )
      assert(
        !differ.length && out.members > 0,
        `${differ.length} members of ${out.members}: ${differ
          .slice(0, 4)
          .map((d) => JSON.stringify(d))
          .join('; ')}`,
      )
      return out
    },
  )
  await check(
    `I8: the text layer of every page the reader's own typesetter lays reads the translation in reading order, and the reading the composer's text module makes without a browser is the browser's, white space aside (${name})`,
    async () => {
      if (!siteHas) return { skipped: siteNone }
      const w = await seamWalk(name)
      const r = w.readings
      const bad = r.filter((x) => x.none || !x.same || x.missing !== null || x.outOfOrder !== null)
      assert(
        r.length > 0 && !bad.length,
        `${bad.length} of ${r.length} pages: ${bad
          .slice(0, 4)
          .map((x) => JSON.stringify(x))
          .join('; ')}`,
      )
      return {
        pages: r.length,
        same: r.filter((x) => x.same).length,
        exact: r.filter((x) => x.exact).length,
        members: r.reduce((a, x) => a + x.members, 0),
      }
    },
  )
}

// ---------------------------------------------------------------- the storage check (design-reduction 3g(2))
await check(
  "storage: the original served from a second origin with one byte changed is refused as `digest`, and served unchanged from it accepted: the reader's range reader holds every chunk to the digest the head names, whoever served it (s1-columns' A under its layer's head; sample-1, four chunks, under the head's recipe)",
  async () => {
    const { page, context } = await newPage()
    try {
      const out = {}
      for (const key of ['s1.pdf', 's1-changed.pdf', 'sample.pdf', 'sample-changed.pdf']) {
        const f = elsewhereFiles.get(key)
        out[key] = await page.evaluate(
          ([u, c, unheld, headFirst]) => window.__h.elsewhere(u, c, { unheld, headFirst }),
          [
            `${elsewhere.origin}/o/${key}`,
            { bytes: f.bytes.length, chunks: f.chunks },
            SEED === 'digest-unheld',
            key.startsWith('sample'),
          ],
        )
      }
      assert(new URL(elsewhere.origin).port !== new URL(server.origin).port, 'the second origin is ours')
      for (const k of ['s1-changed.pdf', 'sample-changed.pdf']) {
        const x = out[k]
        assert(
          x.refusal === 'digest' && x.refused.join(',') === 'digest',
          `${k}, one byte changed at ${elsewhereFiles.get(k).at}: ${JSON.stringify(x)}`,
        )
      }
      for (const k of ['s1.pdf', 'sample.pdf']) {
        const x = out[k]
        assert(
          x.opened === true &&
            x.pages > 0 &&
            x.proved === true &&
            x.read === true &&
            x.refusal === null &&
            x.digested.proven === x.chunks,
          `${k} served unchanged: ${JSON.stringify(x)}`,
        )
      }
      return Object.fromEntries(
        Object.entries(out).map(([k, x]) => [
          k,
          {
            chunks: x.chunks,
            readBeforeTheHead: x.readBefore.chunks,
            proved: x.proved,
            read: x.read,
            refusal: x.refusal,
          },
        ]),
      )
    } finally {
      await context.close()
    }
  },
)

// ---------------------------------------------------------------- the full-width punctuation (lane cjk-punct, punct.mjs)
// s1-columns laid by the reader's own typesetter in each CJK target, the interface the owner's (the document zh-CN), every laid
// page's drawing measured as the browser drew it (AXT_PUNCT_OUT=<file> writes the measures)
const punctOut = {}
for (const target of PUNCT_TARGETS)
  await check(
    `compose: full-width punctuation as its face draws it (s1-columns, ${target}): no mark's ink on a neighbour's, one place in its box a character in a face, every run drawn at the layout's advance (docs/PDF-READER.md §18.48)`,
    async () => {
      if (!siteHas) return { skipped: siteNone }
      const { page, context, errors } = await newPage({ viewport: { width: 5000, height: 900 } })
      try {
        await page.evaluate(() => {
          document.documentElement.lang = 'zh-CN'
        })
        await page.evaluate((u) => window.__h.open(u), indexOf['s1-columns'].original)
        await page.evaluate((t) => window.__h.layer('s1-columns', { typeset: true, target: t }), target)
        const laid = []
        for (const n of [1, 2]) {
          await page.evaluate((n) => window.__h.panes.goToPage('right', n), n)
          await waitFor(page, (n) => !!window.__h.composer.laid(n), n, 60_000)
          if (await page.evaluate((n) => window.__h.composer.laid(n).members.some((m) => m.state === 'laid'), n))
            laid.push(n)
        }
        const m = await measurePunct(page, laid)
        const v = judgePunct(m)
        punctOut[target] = { verdict: v, measures: m }
        assert(!errors.filter((e) => !/status of 404/.test(e)).length, errors.join('; '))
        assert(laid.length && !v.missing.length, `pages laid ${laid}; marks never drawn: ${v.missing.join('')}`)
        assert(
          !v.overlaps.length && !v.wandering.length && !v.advancesOff,
          JSON.stringify({ overlaps: v.overlaps, wandering: v.wandering, advances: v.advances, off: v.advancesOff }),
        )
        return {
          pages: laid,
          marks: v.marks,
          runs: v.runs,
          worstAdvance: v.worstAdvance,
          context: v.context,
          beside: v.beside,
        }
      } finally {
        await context.close()
      }
    },
  )
// ---------------------------------------------------------------- link previews (docs/PDF-READER.md §20.7; the plan's R9)
// The chrome page over s5-links (its head states nine targets: four references, two floats, a heading that runs on, a display, a
// note; a link to a theorem it states none of). AXT_SHOTS=<dir> keeps a shot of the no-hover sheet and of the card's fades.
const PV_SHOTS = process.env.AXT_SHOTS ?? null
/** a link of s5-links on a side: the right's laid one by its key, the left's PDF.js one by its name */
const pvSel = (side, name) =>
  side === 'right'
    ? `#right a.axt-link[href="#${encodeURIComponent(JSON.stringify(name))}"] > .axt-link-box`
    : `#left .annotationLayer .linkAnnotation > a[href="#${name}"]`
async function pvCentre(page, sel) {
  await page.evaluate((s) => document.querySelector(s)?.scrollIntoView({ block: 'center' }), sel)
  await page.waitForTimeout(500)
  return page.evaluate((s) => {
    const r = document.querySelector(s)?.getBoundingClientRect()
    return r ? { x: r.x + r.width / 2, y: r.y + r.height / 2, top: r.top, bottom: r.bottom } : null
  }, sel)
}
async function pvHover(page, sel, wait = 700) {
  await page.mouse.move(2, 300)
  await page.waitForTimeout(450)
  const c = await pvCentre(page, sel)
  if (!c) return null
  await page.mouse.move(c.x, c.y, { steps: 3 })
  await page.waitForTimeout(wait)
  return c
}
const pvShown = (page) =>
  page.evaluate(() => {
    const pv = document.querySelector('.axt-pv:not([data-axt-out]):not(.axt-pv-kept)')
    if (!pv) return null
    const r = pv.getBoundingClientRect()
    // (a crop's pixels drawn: its canvases' ink, not blank)
    let ink = 0
    for (const c of pv.querySelectorAll('canvas')) {
      const d = c.getContext('2d')?.getImageData(0, 0, c.width, c.height).data
      if (d) for (let i = 0; i < d.length; i += 16) if (d[i] < 200) ink++
    }
    return {
      kind: pv.dataset.axtKind,
      text: pv.querySelector('.axt-pv-ref')?.textContent ?? '',
      segs: pv.querySelectorAll('.axt-pv-seg').length,
      fade: !!pv.querySelector('[data-axt-fade]'),
      svgText: pv.querySelectorAll('svg text').length,
      ink,
      quiet: pv.hasAttribute('data-axt-quiet'),
      rect: { top: r.top, bottom: r.bottom, left: r.left },
      role: pv.getAttribute('role'),
    }
  })
const pvPane = (page, side) =>
  page.evaluate((s) => {
    const r = document.getElementById(s).getBoundingClientRect()
    return { top: r.top, bottom: r.bottom }
  }, side)
/** the previews' words in the interface the checks open the chrome in (zh-CN, UI.md S-R-30, S-R-33): the labels the checks
 *  locate controls by */
const ZH = { go: '前往', read: '阅读全文', figure: (n) => `图 ${n}` }
const ENTRY = { 'cite.a': 'A. Author', 'cite.b': 'C. Reader', 'cite.c': 'D. Typesetter', 'cite.d': 'G. Linker' }

await check(
  'previews: each covered kind on each pane, from the head’s targets (a card’s text, a figure, a table, a display, a section running on and fading, a note; the right’s figure crop holding the translated caption; nothing for a link the head states no target of)',
  async () => {
    const { page, context, errors } = await chromeLaid('s5-links', { ui: 'zh-CN' })
    const seen = {}
    try {
      for (const side of ['left', 'right']) {
        for (const [dest, head] of Object.entries(ENTRY)) {
          await pvHover(page, pvSel(side, dest))
          const s = await pvShown(page)
          assert(
            s?.kind === 'card' && s.text.startsWith(head) && s.role === 'tooltip',
            `${side} ${dest}: ${JSON.stringify(s)}`,
          )
        }
        for (const dest of ['figure.1', 'table.1', 'equation.1', 'section.2', 'Hfootnote.1']) {
          await pvHover(page, pvSel(side, dest), 1200)
          const s = await pvShown(page)
          assert(s?.kind === 'crop' && s.ink > 0, `${side} ${dest}: ${JSON.stringify(s)}`)
          if (dest === 'section.2') assert(s.segs === 2 && s.fade, `${side} section: ${JSON.stringify(s)}`)
          else assert(s.segs === 1 && !s.fade, `${side} ${dest}: ${JSON.stringify(s)}`)
          seen[`${side} ${dest}`] = s.svgText
        }
        await pvHover(page, pvSel(side, 'theorem.1'), 900)
        assert(!(await pvShown(page)), `${side} theorem: a preview shown`)
      }
      // (L12: the right pane's figure crop is what the translation draws there, its caption the laid one's SVG)
      assert(
        seen['right figure.1'] > 0 && seen['left figure.1'] === 0,
        `the figure's caption drawn ${JSON.stringify(seen)}`,
      )
      assert(!errors.length, errors.join('; '))
      return seen
    } finally {
      await context.close()
    }
  },
)

/** the preview's crop shown, its rows of device pixels as the screen shows them: how many ink pixels each holds (luma under
 *  128), and its segments' first and last rows */
async function cropRows(page) {
  const r = await page.evaluate(() => {
    const crop = document.querySelector('.axt-pv:not([data-axt-out]) .axt-pv-crop')
    if (!crop) return null
    const c = crop.getBoundingClientRect()
    return {
      clip: { x: c.x, y: c.y, width: c.width, height: c.height },
      dpr: devicePixelRatio,
      segs: [...crop.querySelectorAll('.axt-pv-seg')].map((s) => {
        const b = s.getBoundingClientRect()
        return [b.top - c.y, b.bottom - c.y]
      }),
    }
  })
  if (!r) return null
  const buf = await page.screenshot({ clip: r.clip })
  const ink = await page.evaluate(async (b64) => {
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))
    const bmp = await createImageBitmap(new Blob([bytes], { type: 'image/png' }))
    const c = new OffscreenCanvas(bmp.width, bmp.height)
    const x = c.getContext('2d')
    x.drawImage(bmp, 0, 0)
    const d = x.getImageData(0, 0, bmp.width, bmp.height).data
    const rows = []
    for (let y = 0; y < bmp.height; y++) {
      let on = 0
      for (let i = y * bmp.width * 4; i < (y + 1) * bmp.width * 4; i += 4)
        if (0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2] < 128) on++
      rows.push(on)
    }
    return rows
  }, buf.toString('base64'))
  return { ink, segs: r.segs.map(([a, b]) => [Math.round(a * r.dpr), Math.round(b * r.dpr) - 1]) }
}
/** the lines of text in rows y0..y1 of a crop, top down: each run of rows holding ink, and its baseline: the lowest of its rows
 *  that holds a quarter of its fullest row's ink (the foot of its letters, under which only descenders go) */
function inkLines(ink, y0, y1) {
  const out = []
  for (let y = y0; y <= y1; y++) {
    if (!ink[y]) continue
    let e = y
    while (e < y1 && ink[e + 1]) e++
    const most = Math.max(...ink.slice(y, e + 1))
    let base = y
    for (let q = y; q <= e; q++) if (ink[q] >= most / 4) base = q
    out.push({ top: y, bottom: e, base })
    y = e
  }
  return out
}
await check(
  "previews: a section's window joined over a break, on each pane (s6-seams: a new paragraph under a float TeX set at the next page's top, a paragraph going on over a page break, one going on over a column break): neither part cuts a line at the seam, and the two lines at the seam stand as two lines of one paragraph do in one column, baseline to baseline (the fixture states no paragraph's separation: the lines' own pitch; the owner's report on staging, 2026-11-30: section 5.4's card, its two seam lines over each other and cut, nothing between)",
  async () => {
    // (a wide window at 2x: each pane's page, and so each crop, some twice the size it has at 1,400 px, so that a pixel's
    // rounding is a small part of the pitch read)
    const { page, context, errors } = await chromeLaid(
      's6-seams',
      { ui: 'zh-CN' },
      { dpr: 2, viewport: { width: 2400, height: 1100 } },
    )
    try {
      const out = {}
      for (const side of ['left', 'right'])
        for (const dest of ['section.2', 'section.3', 'section.4']) {
          await pvHover(page, pvSel(side, dest), 1200)
          const s = await pvShown(page)
          assert(s?.kind === 'crop' && s.segs === 2, `${side} ${dest}: ${JSON.stringify(s)}`)
          const rows = await cropRows(page)
          const [[a0, a1], [b0, b1]] = rows.segs
          // (the last line before the seam, the first two after it: the seam's pitch against the part after's own)
          const before = inkLines(rows.ink, a0, a1).at(-1),
            [first, second] = inkLines(rows.ink, b0, b1)
          out[`${side} ${dest}`] = {
            cutBefore: rows.ink[a1],
            cutAfter: rows.ink[b0],
            seam: first.base - before.base,
            lines: second.base - first.base,
          }
        }
      // (every case read before any is judged: the whole table in a failure's line)
      const bad = Object.entries(out).filter(([, g]) => g.cutBefore || g.cutAfter || !(Math.abs(g.seam - g.lines) <= 2))
      assert(
        !bad.length,
        `a line cut at the seam (ink pixels in its edge row), or the seam's pitch (device px) not the lines' own: ${JSON.stringify(out)}`,
      )
      assert(!errors.length, errors.join('; '))
      return out
    } finally {
      await context.close()
    }
  },
)

await check(
  'previews: placement under the line, never over the reader’s foot; a bracket of three swaps in place; text selects and holds the card, a press elsewhere lets it go',
  async () => {
    const { page, context, errors } = await chromeLaid('s5-links', { ui: 'zh-CN' })
    try {
      const out = {}
      for (const side of ['left', 'right']) {
        const c = await pvHover(page, pvSel(side, 'cite.a'))
        const s = await pvShown(page)
        const pane = await pvPane(page, side)
        assert(
          s && (s.rect.top >= c.bottom - 0.5 || s.rect.bottom <= c.top + 0.5),
          `${side}: over its line ${JSON.stringify({ c, s })}`,
        )
        assert(s.rect.bottom <= pane.bottom - 54 + 1, `${side}: over the foot ${JSON.stringify({ s, pane })}`)
        // (along the bracket to its next number: the same place, its content swapped with no motion)
        const b = await page.evaluate(
          (sel) => {
            const r = document.querySelector(sel).getBoundingClientRect()
            return { x: r.x + r.width / 2, y: r.y + r.height / 2 }
          },
          pvSel(side, 'cite.b'),
        )
        await page.mouse.move(b.x, b.y, { steps: 2 })
        await page.waitForTimeout(250)
        const t = await pvShown(page)
        assert(
          t?.text.startsWith(ENTRY['cite.b']) &&
            t.quiet &&
            Math.abs(t.rect.left - s.rect.left) < 1 &&
            Math.abs(t.rect.top - s.rect.top) < 1,
          `${side}: the swap ${JSON.stringify({ s, t })}`,
        )
        out[side] = { at: s.rect.top - c.bottom }
      }
      // (a drag in the card selects its text; the pointer gone, the card stays; a press elsewhere clears it and the card goes)
      await pvHover(page, pvSel('right', 'cite.b'))
      const p = await page.evaluate(() => {
        const r = document.querySelector('.axt-pv .axt-pv-ref').getBoundingClientRect()
        return { x0: r.left + 2, x1: r.left + Math.min(r.width - 4, 200), y: r.top + 8 }
      })
      await page.mouse.move(p.x0, p.y, { steps: 2 })
      await page.mouse.down()
      await page.mouse.move(p.x1, p.y + 10, { steps: 5 })
      await page.mouse.up()
      await page.mouse.move(p.x1 + 300, p.y + 300, { steps: 4 })
      await page.waitForTimeout(700)
      const held = await page.evaluate(() => ({
        sel: getSelection().toString(),
        shown: !!document.querySelector('.axt-pv:not([data-axt-out])'),
      }))
      assert(held.sel.length > 5 && held.shown, `the selection ${JSON.stringify(held)}`)
      await page.mouse.click(5, 500)
      await page.waitForTimeout(500)
      const gone = await page.evaluate(() => ({
        sel: getSelection().toString(),
        shown: !!document.querySelector('.axt-pv:not([data-axt-out])'),
      }))
      assert(!gone.sel && !gone.shown, `after a press elsewhere ${JSON.stringify(gone)}`)
      assert(!errors.length, errors.join('; '))
      return out
    } finally {
      await context.close()
    }
  },
)

/** the words a drag selects over the link `sel`, from before it and from past it to its middle, and from before it to past it: each drag made as the
 *  page is, and with no link of the page there. `wrong`: those that differ, or select nothing */
const dragsOver = async (page, sel) => {
  const [y, before, on, past] = await page.evaluate((q) => {
    const b = document.querySelector(q).getBoundingClientRect()
    return [(b.top + b.bottom) / 2, b.left - b.height, (b.left + b.right) / 2, b.right + b.height]
  }, sel)
  const drag = async (from, to) => {
    await page.evaluate(() => getSelection().removeAllRanges())
    await page.mouse.move(from, y)
    await page.mouse.down()
    await page.mouse.move(to, y, { steps: 12 })
    await page.waitForTimeout(100)
    const picked = await page.evaluate(() => String(getSelection()))
    await page.mouse.up()
    return picked
  }
  const ways = [
    [before, on],
    [past, on],
    [before, past],
  ]
  const all = async () => {
    const out = []
    for (const [from, to] of ways) out.push(await drag(from, to))
    return out
  }
  const links = (display) =>
    page.evaluate((d) => {
      for (const x of document.querySelectorAll('.axt-links, .annotationLayer')) x.style.display = d
    }, display)
  const is = await all()
  await links('none')
  const plain = await all()
  await links('')
  return { is, plain, wrong: ways.flatMap((_, i) => (is[i] && is[i] === plain[i] ? [] : [i])) }
}
await check(
  'links: a drag that selects passes under a link as if it were not there, on the laid page and on the original beside it: from before it and from past it to its middle, and over it (s5-links)',
  async () => {
    const { page, context, errors } = await chromeLaid('s5-links', { ui: 'zh-CN' })
    try {
      const out = {}
      for (const side of ['right', 'left']) {
        await pvCentre(page, pvSel(side, 'cite.a'))
        out[side] = await dragsOver(page, pvSel(side, 'cite.a'))
      }
      assert(
        Object.values(out).every((x) => !x.wrong.length),
        JSON.stringify(out),
      )
      assert(!errors.length, errors.join('; '))
      return out
    } finally {
      await context.close()
    }
  },
)
// (each link of s5-links' page 1, its bracket from its page's part: the links of one owner's one element, Link.owner)
const S5_P1_LINKS = (() => {
  const dir = join(FIX, 's5-links', 'bundle')
  const head = JSON.parse(readFileSync(join(dir, 'head.json'), 'utf8'))
  const part = JSON.parse(readFileSync(join(dir, `${head.parts[0]}.part`), 'utf8'))
  const targets = new Set((head.targets ?? []).map((t) => t[0]))
  const inner = (part.links ?? []).filter((l) => 'dest' in l.to)
  return inner.map((l) => ({
    dest: JSON.parse(l.to.dest),
    target: targets.has(l.to.dest),
    bracket: inner
      .filter((x) => l.owner?.[1] && x.owner?.[0] === l.owner[0] && x.owner?.[1] === l.owner[1])
      .map((x) => JSON.parse(x.to.dest)),
  }))
})()
for (const unlaid of [false, true])
  await check(
    `previews: every link of a ${unlaid ? 'right page not laid (its own page view, PDF.js’s links)' : 'laid right page'} and of the left, each preview at its own bracket: its near edge the design’s gap from the bracket’s box (a raised number’s line foot apart), under it where it fits there, above otherwise; its text from the bracket’s left (staging, 2026-11-28: a card 391 px under its link, placed by another link’s box)`,
    async () => {
      const { page, context, errors } = await chromeLaid('s5-links', {
        ui: 'zh-CN',
        ...(unlaid ? { unlaid: [1] } : {}),
      })
      try {
        const sel = (side, dest) =>
          side === 'right' && !unlaid
            ? `#right [data-page-number="1"] a.axt-link[href="#${encodeURIComponent(JSON.stringify(dest))}"]`
            : `#${side} [data-page-number="1"] .annotationLayer .linkAnnotation > a[href="#${dest}"]`
        const out = {}
        for (const side of ['left', 'right']) {
          if (side === 'right' && unlaid)
            await waitFor(page, (s) => !!document.querySelector(s), sel('right', 'cite.a'), 10_000)
          const rows = []
          for (const l of S5_P1_LINKS) {
            const c = await pvHover(page, sel(side, l.dest), l.target ? 1200 : 900)
            assert(c, `${side} ${l.dest}: no link drawn`)
            const got = await page.evaluate(
              ([s, bracket, side]) => {
                const rect = (el) => {
                  const r = el.getBoundingClientRect()
                  return { left: r.left, top: r.top, right: r.right, bottom: r.bottom }
                }
                const boxes = bracket
                  .map((b) => document.querySelector(b))
                  .filter(Boolean)
                  .map(rect)
                const own = rect(document.querySelector(s))
                const a = [own, ...boxes].reduce((u, r) => ({
                  left: Math.min(u.left, r.left),
                  top: Math.min(u.top, r.top),
                  right: Math.max(u.right, r.right),
                  bottom: Math.max(u.bottom, r.bottom),
                }))
                const pv = document.querySelector('.axt-pv:not([data-axt-out]):not(.axt-pv-kept)')
                const pane = rect(document.getElementById(side))
                return {
                  own,
                  a,
                  pane,
                  pv: pv && {
                    ...rect(pv),
                    kind: pv.dataset.axtKind,
                    at: pv.dataset.axtAt,
                    pad: Number.parseFloat(getComputedStyle(pv).paddingLeft) || 0,
                  },
                }
              },
              [sel(side, l.dest), l.bracket.map((d) => sel(side, d)), side],
            )
            rows.push({ dest: l.dest, got })
          }
          out[side] = rows
        }
        // (judged here, from the rectangles: the design's rule, place.ts's values)
        const GAP = 6,
          EDGE = 12,
          FOOT = 54,
          PAD = 10
        const wrong = []
        let judged = 0
        for (const side of ['left', 'right'])
          for (const { dest, got } of out[side]) {
            const l = S5_P1_LINKS.find((x) => x.dest === dest)
            const { a, pane, pv } = got
            if (!l.target) {
              if (pv) wrong.push(`${side} ${dest}: a preview for a link of no target`)
              continue
            }
            if (!pv) {
              wrong.push(`${side} ${dest}: no preview`)
              continue
            }
            judged++
            const h = pv.bottom - pv.top,
              w = pv.right - pv.left
            const below = pane.bottom - FOOT - a.bottom - GAP
            const line = a.bottom - a.top
            if (pv.top >= a.bottom) {
              // (under: its top the gap under the bracket, or under its line's foot: a raised number's foot at most a line lower)
              const d = pv.top - a.bottom
              if (d < GAP - 1.5 || d > GAP + line + 1.5)
                wrong.push(`${side} ${dest}: ${d.toFixed(1)} px under its bracket`)
            } else {
              const d = a.top - pv.bottom
              if (Math.abs(d - GAP) > 1.5) wrong.push(`${side} ${dest}: above, ${d.toFixed(1)} px over its bracket`)
              if (h <= below)
                wrong.push(`${side} ${dest}: above, though ${h.toFixed(0)} px fit the ${below.toFixed(0)} px under`)
            }
            const inset = pv.kind === 'card' ? pv.pad : PAD
            const left = Math.max(pane.left + EDGE, Math.min(a.left - inset, pane.right - EDGE - w))
            if (Math.abs(pv.left - left) > 1.5)
              wrong.push(`${side} ${dest}: left ${pv.left.toFixed(1)}, the rule's ${left.toFixed(1)}`)
          }
        assert(judged >= 16, `judged ${judged} of the targets' links: ${JSON.stringify(out)}`)
        assert(!wrong.length, wrong.join('; '))
        assert(!errors.length, errors.join('; '))
        return { judged }
      } finally {
        await context.close()
      }
    },
  )

await check(
  'previews: every jump source pushes one entry and shows the capsule (a PDF.js link on the left, a laid link on the right, Enter on one, a page typed, a contents entry); Back and Forward land with the band; scrolling back spends the entry',
  async () => {
    const { page, context, errors } = await chromeLaid('s5-links', { ui: 'zh-CN' })
    const state = () =>
      page.evaluate(() => ({
        n: history.state?.axt?.n ?? 0,
        len: history.length,
        capsule: !!document.querySelector('button.back:not([data-out])'),
        lands: document.querySelectorAll('.axt-land').length,
      }))
    const back = async () => {
      await page.mouse.move(2, 300)
      await page.locator('button.back:not([data-out])').first().click()
      await page.waitForTimeout(800)
    }
    try {
      const got = {}
      for (const [name, go] of [
        [
          'left link',
          async () => {
            const c = await pvCentre(page, pvSel('left', 'figure.1'))
            await page.mouse.click(c.x, c.y)
          },
        ],
        [
          'right laid link',
          async () => {
            const c = await pvCentre(page, pvSel('right', 'table.1'))
            await page.mouse.click(c.x, c.y)
          },
        ],
        [
          'Enter',
          async () => {
            await page.evaluate((s) => document.querySelector(s)?.parentElement?.focus(), pvSel('right', 'cite.a'))
            await page.keyboard.press('Enter')
          },
        ],
        [
          'typed page',
          async () => {
            await page.focus('#right ~ * .pill input, .pill input')
            await page.keyboard.press('ControlOrMeta+a')
            await page.keyboard.type('3')
            await page.keyboard.press('Enter')
          },
        ],
        [
          'contents entry',
          async () => {
            await page.click('button[aria-controls="axt-contents"]')
            await page.waitForTimeout(500)
            await page
              .click('.toc-list a >> nth=-1, .toc-list button >> nth=-1')
              .catch(() => page.locator('.toc-list a, .toc-list button').last().click())
          },
        ],
      ]) {
        const a = await state()
        await go()
        await page.waitForTimeout(400)
        const b = await state()
        got[name] = { n: b.n, capsule: b.capsule, lands: b.lands }
        assert(b.n === a.n + 1 && b.capsule, `${name}: ${JSON.stringify({ a, b })}`)
        if (name !== 'typed page') assert(b.lands > 0, `${name}: no band on arrival ${JSON.stringify(b)}`)
        await back()
        const c = await state()
        assert(c.n === a.n && !c.capsule, `${name}: back ${JSON.stringify({ a, b, c })}`)
        if (name === 'contents entry') await page.click('button[aria-controls="axt-contents"]').catch(() => {})
      }
      // (the browser's Back and Forward over a link's entry: the place left lit coming back, the target lit going forward)
      const c = await pvCentre(page, pvSel('right', 'cite.c'))
      await page.mouse.click(c.x, c.y)
      await page.waitForTimeout(1900)
      await page.goBack({ timeout: 1500 }).catch(() => {})
      await page.waitForTimeout(300)
      const backed = await state()
      await page.waitForTimeout(1900)
      await page.goForward({ timeout: 1500 }).catch(() => {})
      await page.waitForTimeout(300)
      const forward = await state()
      assert(backed.n === 0 && !backed.capsule && backed.lands > 0, `Back ${JSON.stringify(backed)}`)
      assert(forward.n === 1 && forward.capsule && forward.lands > 0, `Forward ${JSON.stringify(forward)}`)
      // (scrolled back to the place left: the entry spent, the capsule gone, nothing moved)
      await page.goBack({ timeout: 1500 }).catch(() => {})
      await page.waitForTimeout(600)
      // (the Back restores the place cite.c was clicked at, under the pointer left resting there: cite.c's card opens, as any
      // link's under a resting pointer, and rides over cite.d. The pointer leaves the links first, and cite.d is clicked once its
      // link is what stands at its centre: a click on that card is the card's, no jump)
      await page.mouse.move(2, 300)
      const top0 = await page.evaluate(() => document.getElementById('right').scrollTop)
      const dSel = pvSel('right', 'cite.d')
      const d = await pvCentre(page, dSel)
      const bare = await waitFor(
        page,
        ([s, x, y]) => document.elementFromPoint(x, y) === document.querySelector(s),
        [dSel, d.x, d.y],
        5000,
      ).then(
        () => null,
        () =>
          page.evaluate(
            ([x, y]) => ({
              at: document.elementFromPoint(x, y)?.className ?? null,
              preview: document.querySelector('.axt-pv:not([data-axt-out])')?.textContent?.slice(0, 40) ?? null,
            }),
            [d.x, d.y],
          ),
      )
      assert(!bare, `cite.d covered at its centre ${JSON.stringify(bare)}`)
      await page.mouse.click(d.x, d.y)
      await page.waitForTimeout(800)
      const jumped = await state()
      await page.evaluate((t) => document.getElementById('right').scrollTo({ top: t }), top0)
      await page.waitForTimeout(900)
      const spent = await state()
      assert(jumped.n === 1 && spent.n === 0 && !spent.capsule, `the spend ${JSON.stringify({ jumped, spent })}`)
      assert(!errors.length, errors.join('; '))
      return got
    } finally {
      await context.close()
    }
  },
)

await check(
  'previews: narrow (390 × 844): a tap opens the sheet, a native modal dialog named by its target, the go-to button alone (no search while SEARCH_URL is null), Esc closes it, the go-to button jumps; each number of [1, 2, 3] its own entry',
  async () => {
    // (the window's errors read in every engine, as every page's are: the reader opened where the paper's id does not fit raised
    // a ResizeObserver loop in each, which WebKit's driver alone told, §5)
    const { page, context, errors } = await chromeLaid(
      's5-links',
      { ui: 'zh-CN' },
      { viewport: { width: 390, height: 844 } },
    )
    try {
      const sheet = () =>
        page.evaluate(() => {
          const d = document.querySelector('dialog.axt-sheet[open]')
          return d
            ? {
                label: d.getAttribute('aria-label'),
                text: d.querySelector('.axt-pv-ref')?.textContent ?? '',
                buttons: [...d.querySelectorAll('button')].map((b) => b.textContent),
                modal: d.matches(':modal'),
              }
            : null
        })
      for (const [dest, head] of Object.entries(ENTRY).slice(0, 3)) {
        const c = await pvCentre(page, pvSel('right', dest))
        await page.mouse.click(c.x, c.y)
        await page.waitForTimeout(600)
        const s = await sheet()
        assert(s?.modal && s.text.startsWith(head) && s.buttons.join() === ZH.go, `${dest}: ${JSON.stringify(s)}`)
        await page.keyboard.press('Escape')
        await page.waitForTimeout(400)
        assert(!(await sheet()), `${dest}: Esc left it open`)
      }
      const f = await pvCentre(page, pvSel('right', 'figure.1'))
      await page.mouse.click(f.x, f.y)
      await page.waitForTimeout(600)
      const s = await sheet()
      assert(s?.label === ZH.figure('1') && s.buttons.join() === ZH.go, `the figure's sheet ${JSON.stringify(s)}`)
      await page.click('dialog.axt-sheet[open] button')
      await page.waitForTimeout(600)
      const after = await page.evaluate(() => ({
        n: history.state?.axt?.n ?? 0,
        sheet: !!document.querySelector('dialog.axt-sheet[open]'),
      }))
      assert(after.n === 1 && !after.sheet, `the go-to button ${JSON.stringify(after)}`)
      assert(!errors.length, errors.join('; '))
      return { figure: s }
    } finally {
      await context.close()
    }
  },
)

await check(
  'previews: the keyboard on a narrow or hoverless window: Enter on a link with a target opens its sheet, the go-to button reached by Tab and pressed by Enter jumps and takes the focus to the page jumped to, as Enter on that link does on a wide window',
  async () => {
    const out = {},
      wrong = []
    for (const [name, page0] of [
      ['wide', { viewport: { width: 1280, height: 800 } }],
      ['narrow', { viewport: { width: 390, height: 844 } }],
      ['no hover', { touch: true, viewport: { width: 1280, height: 800 } }],
    ]) {
      out[name] = {}
      // (links of page 1: to a reference, its entry on page 6 (a card); to the table, on page 2 (a crop). Each on a page of its
      // own: a jump parks the page jumped from, its links out of the layout until it comes near again)
      for (const [dest, to] of [
        ['cite.a', '6'],
        ['table.1', '2'],
      ]) {
        const { page, context, errors } = await chromeLaid('s5-links', { ui: 'zh-CN' }, page0)
        try {
          const sel = pvSel('right', dest)
          await pvCentre(page, sel)
          const at = await page.evaluate((s) => {
            const a = document.querySelector(s)?.parentElement
            a?.focus()
            return document.activeElement === a
          }, sel)
          const n0 = await page.evaluate(() => history.state?.axt?.n ?? 0)
          await page.keyboard.press('Enter')
          await page.waitForTimeout(600)
          const sheet = await page.evaluate(() => !!document.querySelector('dialog.axt-sheet[open]'))
          const onGo = () => page.evaluate(() => !!document.activeElement?.matches?.('dialog.axt-sheet[open] button'))
          let tabs = 0
          if (sheet) {
            while (tabs < 8 && !(await onGo())) {
              await page.keyboard.press('Tab')
              tabs++
            }
            if (!(await onGo())) wrong.push(`${name}, ${dest}: the go-to button never reached by Tab`)
            await page.keyboard.press('Enter')
          }
          await page.waitForTimeout(900)
          const after = await page.evaluate(() => ({
            n: history.state?.axt?.n ?? 0,
            open: !!document.querySelector('dialog.axt-sheet[open]'),
            focus: document.activeElement?.closest?.('#right [data-page-number]')?.dataset.pageNumber ?? null,
            link: !!document.activeElement?.closest?.('a.axt-link'),
          }))
          const got = { at, sheet, tabs, ...after, n: after.n - n0 }
          out[name][dest] = got
          // (the link focused for the Enter; its sheet on a window with one, none on a wide window)
          if (!at) wrong.push(`${name}, ${dest}: the link not focused`)
          if (sheet !== (name !== 'wide')) wrong.push(`${name}, ${dest}: the sheet`)
          if (got.n !== 1 || after.open) wrong.push(`${name}, ${dest}: the jump`)
          if (after.focus !== to || after.link) wrong.push(`${name}, ${dest}: the focus after the jump`)
          assert(!errors.length, errors.join('; '))
        } finally {
          await context.close()
        }
      }
    }
    assert(!wrong.length, `${wrong.join('; ')} ${JSON.stringify(out)}`)
    return out
  },
)

// (a zoom wheel's fate, read at the window once it has bubbled there: its default prevented by the reader or left to the
// browser, which zooms the page; the right pane's scroll and the panes' scale beside it)
async function zoomWheelOver(page, x, y) {
  await page.evaluate(() => {
    window.__zw = []
    window.addEventListener('wheel', (e) => window.__zw.push(e.defaultPrevented), { once: true })
  })
  const read = () =>
    page.evaluate(() => ({
      top: Math.round(document.getElementById('right').scrollTop),
      scale: window.__c.reader?.state().view.scale ?? null,
    }))
  const before = await read()
  await page.mouse.move(x, y)
  await page.keyboard.down('Control')
  await page.mouse.wheel(0, -40)
  await page.keyboard.up('Control')
  await page.waitForTimeout(700)
  const after = await read()
  return { prevented: await page.evaluate(() => window.__zw[0] ?? null), before, after }
}
await check(
  'previews: a zoom gesture (Ctrl and the wheel, a trackpad’s pinch) over a crop, a kept panel or the sheet never zooms the page, nor scrolls the pane; over the pane it still zooms the panes',
  async () => {
    const { page, context, errors } = await chromeLaid('s5-links', { ui: 'zh-CN' })
    const out = {}
    try {
      const shown = () => page.evaluate(() => !!document.querySelector('.axt-pv:not([data-axt-out])'))
      const still = (w) => w.after.top === w.before.top && w.after.scale === w.before.scale
      // (a hover crop)
      await pvHover(page, pvSel('right', 'figure.1'), 1200)
      const r = await page.evaluate(() => {
        const b = document.querySelector('.axt-pv:not([data-axt-out])').getBoundingClientRect()
        return { x: b.left + b.width / 2, y: b.top + b.height / 2 }
      })
      out.crop = await zoomWheelOver(page, r.x, r.y)
      assert(
        out.crop.prevented === true && still(out.crop) && (await shown()),
        `over a crop ${JSON.stringify(out.crop)}`,
      )
      // (kept: a click on the crop)
      await page.mouse.click(r.x, r.y)
      await page.waitForTimeout(400)
      const k = await page.evaluate(() => {
        const b = document.querySelector('.axt-pv.axt-pv-kept')?.getBoundingClientRect()
        return b && { x: b.left + b.width / 2, y: b.top + b.height / 2 }
      })
      assert(k, 'no kept panel')
      out.kept = await zoomWheelOver(page, k.x, k.y)
      assert(out.kept.prevented === true && still(out.kept), `over a kept panel ${JSON.stringify(out.kept)}`)
      // (the panes' own pinch, over the left pane away from any preview: taken by the panes, as before)
      const left = await page.evaluate(() => {
        const b = document.getElementById('left').getBoundingClientRect()
        return { x: b.left + 40, y: b.bottom - 120 }
      })
      out.pane = await zoomWheelOver(page, left.x, left.y)
      assert(
        out.pane.prevented === true && out.pane.after.scale > out.pane.before.scale,
        `over a pane ${JSON.stringify(out.pane)}`,
      )
      assert(!errors.length, errors.join('; '))
    } finally {
      await context.close()
    }
    // (the sheet, narrow)
    const n = await chromeLaid('s5-links', { ui: 'zh-CN' }, { viewport: { width: 390, height: 844 } })
    try {
      const f = await pvCentre(n.page, pvSel('right', 'figure.1'))
      await n.page.mouse.click(f.x, f.y)
      await n.page.waitForTimeout(700)
      const d = await n.page.evaluate(() => {
        const b = document.querySelector('dialog.axt-sheet[open]')?.getBoundingClientRect()
        return b && { x: b.left + b.width / 2, y: b.top + 40 }
      })
      assert(d, 'no sheet')
      out.sheet = await zoomWheelOver(n.page, d.x, d.y)
      assert(out.sheet.prevented === true, `over the sheet ${JSON.stringify(out.sheet)}`)
      assert(!n.errors.length, n.errors.join('; '))
    } finally {
      await n.context.close()
    }
    return out
  },
)

// ---------------------------------------------------------------- a kept panel's own zoom (the owner's approved eighth prototype)
/** the kept panel now: its box, its image's box, its chip's state and digits, its drawing (scaled or drawn at its size; its
 *  canvases' pixels), the page's own zoom and the panes' scale */
const pvKept = (page) =>
  page.evaluate(() => {
    const pv = document.querySelector('.axt-pv.axt-pv-kept:not([data-axt-out])')
    if (!pv) return null
    const r = pv.getBoundingClientRect()
    const k = pv.querySelector('.axt-pv-kv')?.getBoundingClientRect()
    const chip = pv.querySelector('.axt-pv-chip')
    return {
      box: { left: r.left, top: r.top, right: r.right, bottom: r.bottom },
      img: k ? { left: k.left, top: k.top, w: k.width, h: k.height } : null,
      chip: pv.dataset.axtChip ?? null,
      pct: chip?.textContent ?? null,
      scaled: pv.querySelector('.axt-pv-crop')?.style.transform ?? '',
      px: [...pv.querySelectorAll('canvas')].reduce((a, c) => a + c.width * c.height, 0),
      vv: window.visualViewport?.scale ?? 1,
      pane: window.__c.reader?.state().view.scale ?? null,
      W: innerWidth,
      H: innerHeight,
    }
  })
/** a crop of `dest` on `side` kept (hovered, then clicked), the chip's states watched from then on (window.__chips) */
async function pvKeep(page, side, dest) {
  if (!(await pvHover(page, pvSel(side, dest), 1200))) return null
  const r = await page.evaluate(() => {
    const b = document.querySelector('.axt-pv:not([data-axt-out])')?.getBoundingClientRect()
    return b && { x: b.left + b.width / 2, y: b.top + b.height / 2 }
  })
  if (!r) return null
  await page.mouse.click(r.x, r.y)
  await page.waitForTimeout(400)
  await page.evaluate(() => {
    const pv = document.querySelector('.axt-pv.axt-pv-kept:not([data-axt-out])')
    window.__chips = []
    if (!pv) return
    new MutationObserver(() => {
      if (window.__chips.at(-1) !== pv.dataset.axtChip) window.__chips.push(pv.dataset.axtChip)
    }).observe(pv, { attributes: true, attributeFilter: ['data-axt-chip'] })
  })
  return pvKept(page)
}
/** `n` zoom wheels (Ctrl held: Chrome's reading of a trackpad's pinch) at (x, y), 30 ms apart, then `wait` ms */
async function pvPinch(page, x, y, n, dy = -40, wait = 400) {
  await page.mouse.move(x, y)
  await page.keyboard.down('Control')
  for (let i = 0; i < n; i++) {
    await page.mouse.wheel(0, dy)
    await page.waitForTimeout(30)
  }
  await page.keyboard.up('Control')
  if (wait) await page.waitForTimeout(wait)
}
/** every zoom wheel that reaches the window counted, and those whose default nobody prevented (the browser's page zoom) */
const pvWheelWatch = (page) =>
  page.evaluate(() => {
    window.__zwn = { all: 0, open: 0 }
    window.addEventListener('wheel', (e) => {
      if (!e.ctrlKey) return
      window.__zwn.all++
      if (!e.defaultPrevented) window.__zwn.open++
    })
  })
/** the kept panel closed (the pointer away, Esc) */
async function pvClose(page) {
  await page.mouse.move(2, 300)
  await page.keyboard.press('Escape')
  await page.waitForTimeout(400)
}
/** the panel dragged by its middle so that its corner `at` (tl, tr, bl, br) goes as far as the rule lets it */
async function pvDragTo(page, at) {
  const k = await pvKept(page)
  const x = (k.box.left + k.box.right) / 2,
    y = (k.box.top + k.box.bottom) / 2
  await page.mouse.move(x, y)
  await page.mouse.down()
  await page.mouse.move(at[1] === 'l' ? 0 : k.W, at[0] === 't' ? 0 : k.H, { steps: 6 })
  await page.mouse.up()
  await page.waitForTimeout(200)
  return pvKept(page)
}
/** the chip's computed dress: its opacity, ground, blur, ink, shadow, pointer events, cursor, the alpha of its ground and ink */
const pvChipDress = (page) =>
  page.evaluate(() => {
    const c = document.querySelector('.axt-pv-kept:not([data-axt-out]) .axt-pv-chip')
    const s = getComputedStyle(c)
    const alpha = (v) => Number(/\/\s*([\d.]+)\)$/.exec(v)?.[1] ?? /rgba\([^)]*,\s*([\d.]+)\)$/.exec(v)?.[1] ?? 1)
    return {
      opacity: s.opacity,
      background: s.backgroundColor,
      ground: alpha(s.backgroundColor),
      blur: s.backdropFilter,
      ink: alpha(s.color),
      shadow: s.boxShadow,
      events: s.pointerEvents,
      cursor: s.cursor,
      wake: s.transitionDuration,
    }
  })
await check(
  'previews: a kept panel’s own zoom (the owner’s approved eighth prototype): a Ctrl-wheel (Chrome’s pinch), WebKit’s gesture events and two touch pointers zoom its image about the pointer, never the page; the chip live, then glass, awake near it, in the prototype’s values; its press and the keys +, -, 0 take it back; drawn again once settled; reduced motion at once',
  async () => {
    const { page, context, errors } = await chromeLaid('s5-links', { ui: 'zh-CN' })
    const out = {}
    try {
      await pvWheelWatch(page)
      // (the left's figure: room on every side for it to grow without the rule moving it)
      const k0 = await pvKeep(page, 'left', 'figure.1')
      assert(k0?.img && k0.chip === 'none' && k0.pct, `kept ${JSON.stringify(k0)}`)
      out.opened = { w: k0.img.w, h: k0.img.h, pct: k0.pct, px: k0.px }
      // (about the pointer: its place in the image stays under it; the chip live while the wheel runs, then glass or awake)
      const px = k0.img.left + k0.img.w * 0.6,
        py = k0.img.top + k0.img.h * 0.7
      await pvPinch(page, px, py, 4, -40, 600)
      const k1 = await pvKept(page)
      const fx = (px - k1.img.left) / k1.img.w,
        fy = (py - k1.img.top) / k1.img.h
      const chips = await page.evaluate(() => window.__chips)
      out.about = { w: k1.img.w, pct: k1.pct, fx: +fx.toFixed(4), fy: +fy.toFixed(4), chips, px: k1.px }
      assert(k1.img.w > k0.img.w * 1.4, `grew ${JSON.stringify(out.about)}`)
      assert(Math.abs(fx - 0.6) < 0.01 && Math.abs(fy - 0.7) < 0.01, `about the pointer ${JSON.stringify(out.about)}`)
      assert(chips[0] === 'live' && ['ghost', 'awake'].includes(chips.at(-1)), `chip ${chips}`)
      assert(k1.scaled === '' && k1.px > k0.px, `drawn again at its size ${JSON.stringify(out.about)}`)
      assert(k1.vv === 1 && k1.pane === k0.pane, `the page or the panes zoomed ${JSON.stringify(k1)}`)
      // (glass: away from the chip on the panel; awake: within 28 px of it)
      await page.mouse.move(k1.img.left + k1.img.w - 20, k1.img.top + k1.img.h - 20)
      await page.waitForTimeout(300)
      const ghost = { state: (await pvKept(page)).chip, ...(await pvChipDress(page)) }
      const chipBox = await page.evaluate(() => {
        const r = document.querySelector('.axt-pv-kept .axt-pv-chip').getBoundingClientRect()
        return { left: r.left, top: r.top, right: r.right, bottom: r.bottom }
      })
      await page.mouse.move(chipBox.right + 20, (chipBox.top + chipBox.bottom) / 2 + 10)
      await page.waitForTimeout(300)
      const awake = { state: (await pvKept(page)).chip, ...(await pvChipDress(page)) }
      // (live: wheels dispatched every 50 ms over 400 ms, read at 300)
      const live = await page.evaluate(async () => {
        const pv = document.querySelector('.axt-pv-kept:not([data-axt-out])')
        const r = pv.querySelector('.axt-pv-kv').getBoundingClientRect()
        const at = { clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 }
        let read = null
        for (let t = 0; t < 400; t += 50) {
          pv.querySelector('.axt-pv-kv').dispatchEvent(
            new WheelEvent('wheel', { deltaY: 2, ctrlKey: true, bubbles: true, cancelable: true, ...at }),
          )
          await new Promise((f) => setTimeout(f, 50))
          if (t === 300) {
            const s = getComputedStyle(pv.querySelector('.axt-pv-chip'))
            read = { state: pv.dataset.axtChip, color: s.color, events: s.pointerEvents }
          }
        }
        return read
      })
      live.ink = Number(/\/\s*([\d.]+)\)$/.exec(live.color)?.[1] ?? 1)
      out.dress = { ghost, awake, live }
      assert(
        ghost.state === 'ghost' &&
          ghost.opacity === '1' &&
          Math.abs(ghost.ground - 0.4) < 0.01 &&
          ghost.blur === 'blur(0.5px)' &&
          Math.abs(ghost.ink - 0.7) < 0.01 &&
          ghost.events === 'auto',
        `ghost ${JSON.stringify(ghost)}`,
      )
      assert(
        awake.state === 'awake' &&
          Math.abs(awake.ground - 0.96) < 0.01 &&
          awake.blur === 'blur(16px) saturate(1.5)' &&
          awake.shadow !== 'none' &&
          awake.cursor === 'pointer' &&
          awake.wake.includes('0.12s'),
        `awake ${JSON.stringify(awake)}`,
      )
      assert(live.state === 'live' && live.ink === 1 && live.events === 'none', `live ${JSON.stringify(live)}`)
      // (the press: back to the size it opened at, then no chip)
      await page.waitForTimeout(1500)
      const cb = await page.evaluate(() => {
        const r = document.querySelector('.axt-pv-kept .axt-pv-chip').getBoundingClientRect()
        return { x: r.left + r.width / 2, y: r.top + r.height / 2 }
      })
      await page.mouse.move(cb.x, cb.y)
      await page.waitForTimeout(200)
      await page.mouse.click(cb.x, cb.y)
      await page.waitForTimeout(600)
      const k2 = await pvKept(page)
      out.press = { w: k2.img.w, pct: k2.pct, chip: k2.chip, px: k2.px }
      assert(
        Math.abs(k2.img.w - k0.img.w) <= 1 && k2.chip === 'none' && k2.pct === k0.pct,
        `press ${JSON.stringify(out.press)}`,
      )
      // (the keys on the focused panel: + and - by a tenth, 0 back)
      await page.evaluate(() => document.querySelector('.axt-pv-kept:not([data-axt-out])').focus())
      const keyTo = async (k) => {
        await page.keyboard.press(k)
        await page.waitForTimeout(400)
        return (await pvKept(page)).img.w
      }
      const plus = await keyTo('+'),
        plus2 = await keyTo('+'),
        minus = await keyTo('-'),
        zero = await keyTo('0')
      out.keys = { plus, plus2, minus, zero }
      assert(
        Math.abs(plus - k0.img.w * 1.1) <= 2 &&
          Math.abs(plus2 - k0.img.w * 1.21) <= 2 &&
          Math.abs(minus - plus) <= 1 &&
          Math.abs(zero - k0.img.w) <= 1,
        `keys ${JSON.stringify(out.keys)}`,
      )
      // (WebKit's gesture events, dispatched as Safari sends a trackpad's pinch: prevented, and the panel zoomed by their scale)
      out.webkit = await page.evaluate(() => {
        const kv = document.querySelector('.axt-pv-kept:not([data-axt-out]) .axt-pv-kv')
        const r = kv.getBoundingClientRect()
        const ev = (type, scale) => {
          const e = new Event(type, { bubbles: true, cancelable: true })
          Object.assign(e, { scale, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 })
          kv.dispatchEvent(e)
          return e.defaultPrevented
        }
        const prevented = [ev('gesturestart', 1), ev('gesturechange', 1.4)]
        const w = kv.getBoundingClientRect().width
        prevented.push(ev('gestureend', 1.4))
        return { prevented, ratio: w / r.width }
      })
      assert(
        out.webkit.prevented.every(Boolean) && Math.abs(out.webkit.ratio - 1.4) < 0.02,
        `WebKit ${JSON.stringify(out.webkit)}`,
      )
      await page.waitForTimeout(1600)
      await page.keyboard.press('0')
      await page.waitForTimeout(600)
      // (two fingers, by their spread, about their midpoint: the reader's one touch reading, zoom-gesture.ts; each finger's pointer
      // event first and then its touch event, in a browser's order. WebKit's Touch has no constructor and Firefox's touch events
      // are off without a touch screen: there the reading is held by its unit rows and by the panes' rows of Chromium's own
      // touches)
      out.touch = await page.evaluate(() => {
        const kv = document.querySelector('.axt-pv-kept:not([data-axt-out]) .axt-pv-kv')
        const r = kv.getBoundingClientRect()
        const y = r.top + r.height / 2,
          x = r.left + r.width / 2
        const at = new Map()
        let touch
        try {
          touch = (id) => new Touch({ identifier: id, target: kv, clientX: at.get(id) ?? 0, clientY: y })
          touch(0)
        } catch {
          return { ratio: null, why: 'no Touch made here' }
        }
        const p = (type, id, px) => {
          if (px !== null) at.set(id, px)
          kv.dispatchEvent(
            new PointerEvent(`pointer${type}`, {
              pointerId: id,
              pointerType: 'touch',
              isPrimary: id === 11,
              clientX: at.get(id),
              clientY: y,
              bubbles: true,
              button: 0,
            }),
          )
          const changed = [touch(id)]
          if (type === 'up') at.delete(id)
          kv.dispatchEvent(
            new TouchEvent(`touch${type === 'down' ? 'start' : type === 'up' ? 'end' : 'move'}`, {
              bubbles: true,
              touches: [...at.keys()].map(touch),
              changedTouches: changed,
            }),
          )
        }
        p('down', 11, x - 40)
        p('down', 12, x + 40)
        p('move', 12, x + 80)
        const w = kv.getBoundingClientRect().width
        p('up', 12, null)
        p('up', 11, null)
        return { ratio: w / r.width }
      })
      assert(out.touch.ratio === null || Math.abs(out.touch.ratio - 1.5) < 0.02, `touch ${JSON.stringify(out.touch)}`)
      await page.waitForTimeout(1600)
      // (reduced motion: a key's step at once, the chip's wake 0 ms)
      await page.emulateMedia({ reducedMotion: 'reduce' })
      await page.evaluate(() => document.querySelector('.axt-pv-kept:not([data-axt-out])').focus())
      await page.keyboard.press('0')
      const before = (await pvKept(page)).img.w
      await page.keyboard.press('+')
      const at = (await pvKept(page)).img.w
      const wake = (await pvChipDress(page)).wake
      out.reduced = { before, at, wake }
      // (its opacity keeps the quick tempo; the wake into the ×'s dress is at once)
      const wakes = wake.split(', ').slice(1)
      assert(
        Math.abs(at - before * 1.1) <= 2 && wakes.length === 3 && wakes.every((x) => x === '0s'),
        `reduced ${JSON.stringify(out.reduced)}`,
      )
      await page.emulateMedia({ reducedMotion: 'no-preference' })
      out.wheels = await page.evaluate(() => window.__zwn)
      assert(out.wheels.all > 0 && out.wheels.open === 0, `a zoom wheel left to the page ${JSON.stringify(out.wheels)}`)
      assert((await pvKept(page)).vv === 1, 'the page zoomed')
      assert(!errors.length, errors.join('; '))
    } finally {
      await context.close()
    }
    return out
  },
)
await check(
  'previews: a kept panel’s most, from near each edge (the reader’s window less the rule’s margins; 300 % on a large window), whole inside the one rule; inert where its least is its most (a strip under 96 px opened at its most); its drawing at the most measured and let go on closing',
  async () => {
    const out = {}
    const inside = (k) =>
      k.box.left >= 8 - 0.5 && k.box.top >= 52 - 0.5 && k.box.right <= k.W - 8 + 0.5 && k.box.bottom <= k.H - 8 + 0.5
    const bound = (k) =>
      k.pct === '300%' ? '300%' : k.img.h >= k.H - 80 - 3 ? 'height' : k.img.w >= k.W - 36 - 3 ? 'width' : null
    const { page, context, errors } = await chromeLaid('s5-links', { ui: 'zh-CN' })
    try {
      await pvWheelWatch(page)
      for (const [side, dest] of [
        ['right', 'figure.1'],
        ['left', 'table.1'],
        ['right', 'section.2'],
      ])
        for (const at of ['tl', 'tr', 'bl', 'br']) {
          const k0 = await pvKeep(page, side, dest)
          assert(k0?.img, `${side} ${dest}: not kept`)
          const k1 = await pvDragTo(page, at)
          // (the pinch at the panel's own corner by that edge, 15 px into its image)
          const x = at[1] === 'l' ? k1.img.left + 15 : k1.img.left + k1.img.w - 15,
            y = at[0] === 't' ? k1.img.top + 15 : k1.img.top + k1.img.h - 15
          await pvPinch(page, x, y, 60, -40, 600)
          const k = await pvKept(page)
          const row = {
            opened: k0.pct,
            most: k.pct,
            by: bound(k),
            img: [Math.round(k.img.w), Math.round(k.img.h)],
            px: k.px,
          }
          out[`${side} ${dest} ${at}`] = row
          assert(inside(k), `${side} ${dest} ${at}: past the rule ${JSON.stringify(k.box)}`)
          assert(row.by, `${side} ${dest} ${at}: stopped short of every limit ${JSON.stringify(row)}`)
          if (at === 'br') {
            // (its drawing let go on closing)
            await page.evaluate(() => {
              window.__pvc = [...document.querySelectorAll('.axt-pv-kept:not([data-axt-out]) canvas')]
            })
            await pvClose(page)
            const left = await page.evaluate(() => window.__pvc.reduce((a, c) => a + c.width * c.height, 0))
            assert(left === 0, `${side} ${dest}: ${left} pixels held after closing`)
          } else await pvClose(page)
        }
      // (inert: the panes at 300 %, a display opens at 300 %, its most, its strip under 96 px, so that its least is its opening
      // size: its least is its most, a gesture does nothing either way, no chip)
      await page.evaluate(() => window.__c.reader.do({ do: 'zoom', to: 3 }))
      await page.waitForTimeout(1500)
      const e0 = await pvKeep(page, 'right', 'equation.1')
      assert(e0?.img, 'equation: not kept')
      await pvPinch(page, e0.img.left + e0.img.w / 2, e0.img.top + e0.img.h / 2, 10, -40, 600)
      await pvPinch(page, e0.img.left + e0.img.w / 2, e0.img.top + e0.img.h / 2, 10, 40, 600)
      await page.evaluate(() => document.querySelector('.axt-pv-kept:not([data-axt-out])').focus())
      await page.keyboard.press('+')
      await page.waitForTimeout(400)
      await page.keyboard.press('-')
      await page.waitForTimeout(400)
      const e1 = await pvKept(page)
      const side0 = Math.min(e0.box.right - e0.box.left, e0.box.bottom - e0.box.top)
      const chips = await page.evaluate(() => window.__chips)
      out.inert = { opened: e0.pct, side: Math.round(side0), after: e1.pct, w: [e0.img.w, e1.img.w], chips }
      assert(
        side0 < 96 && e1.img.w === e0.img.w && !chips.length && e1.chip === 'none',
        `inert ${JSON.stringify(out.inert)}`,
      )
      await pvClose(page)
      await page.evaluate(() => window.__c.reader.do({ do: 'zoom', to: 'page-width' }))
      out.wheels = await page.evaluate(() => window.__zwn)
      assert(out.wheels.open === 0, `a zoom wheel left to the page ${JSON.stringify(out.wheels)}`)
      assert(!errors.length, errors.join('; '))
    } finally {
      await context.close()
    }
    // (a large window: a note reaches 300 %)
    const big = await chromeLaid('s5-links', { ui: 'zh-CN' }, { viewport: { width: 2560, height: 1440 } })
    try {
      const n0 = await pvKeep(big.page, 'right', 'Hfootnote.1')
      assert(n0?.img, 'note: not kept')
      await pvPinch(big.page, n0.img.left + n0.img.w / 2, n0.img.top + n0.img.h / 2, 80, -40, 600)
      const n1 = await pvKept(big.page)
      out.large = { opened: n0.pct, most: n1.pct, by: bound(n1), px: n1.px }
      assert(n1.pct === '300%' && inside(n1), `large ${JSON.stringify(out.large)}`)
      assert(!big.errors.length, big.errors.join('; '))
    } finally {
      await big.context.close()
    }
    return out
  },
)
// ---------------------------------------------------------------- a kept panel's sharpness at a scale past its pane's, and its window
/** each canvas of the kept panel's image: its backing pixels against its shown box in device pixels */
const pvBacking = (page) =>
  page.evaluate(() =>
    [...document.querySelectorAll('.axt-pv-kept:not([data-axt-out]) .axt-pv-kv canvas')].map((c) => {
      const r = c.getBoundingClientRect()
      return {
        cls: c.className,
        px: [c.width, c.height],
        shown: [Math.round(r.width * devicePixelRatio), Math.round(r.height * devicePixelRatio)],
        dpr: devicePixelRatio,
      }
    }),
  )
/** whether every canvas of a kept panel's image holds its shown size's device pixels, within a CSS px either way (a segment's
 *  box is its region's rounded up to a whole CSS px, crop.ts: 2,515 device px of a box 1,257.6 CSS px across shown in 1,258) */
const pvBacked = (b) =>
  b.length > 0 &&
  b.every((c) => {
    const d = Math.max(1, Math.ceil(c.dpr))
    return Math.abs(c.px[0] - c.shown[0]) <= d && Math.abs(c.px[1] - c.shown[1]) <= d
  })
/** the kept panel's crop drawn again in place after a gesture (no transform left on it), waited for */
const pvSettled = (page, ms = 8000) =>
  waitFor(
    page,
    () => {
      const c = document.querySelector('.axt-pv-kept:not([data-axt-out]) .axt-pv-crop')
      return !!c && c.style.transform === ''
    },
    null,
    ms,
  )
/** the kept panel's image as shown, its screenshot decoded in the page (device pixels): the figure's frame found by its top
 *  rule (the first dark pixel down the middle column), then its left rule along a row inside the frame, 30 % of the image down
 *  from that rule: the rule's darkest luma (Rec. 709) and, on each side of it, the pixels between the paper and that ink (an
 *  edge's own pixels: one where the rule is drawn at the device's pixels, several where a coarser drawing is scaled up); the
 *  row's place (CSS px) for a close-up. Null where no frame is found */
async function pvRule(page) {
  const clip = await page.evaluate(() => {
    const b = document.querySelector('.axt-pv-kept:not([data-axt-out]) .axt-pv-kv').getBoundingClientRect()
    return { x: b.left, y: b.top, width: b.width, height: b.height }
  })
  const buf = await page.screenshot({ clip })
  const r = await page.evaluate(async (b64) => {
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))
    const bmp = await createImageBitmap(new Blob([bytes], { type: 'image/png' }))
    const W = bmp.width,
      H = bmp.height
    const c = new OffscreenCanvas(W, H)
    const x = c.getContext('2d')
    x.drawImage(bmp, 0, 0)
    const d = x.getImageData(0, 0, W, H).data
    const at = (i, j) => 0.2126 * d[(j * W + i) * 4] + 0.7152 * d[(j * W + i) * 4 + 1] + 0.0722 * d[(j * W + i) * 4 + 2]
    let top = -1
    for (let j = 0; j < H; j++)
      if (at(W >> 1, j) < 128) {
        top = j
        break
      }
    if (top < 0) return null
    const y = Math.min(H - 1, top + Math.round(H * 0.3))
    const row = Array.from({ length: W }, (_, i) => at(i, y))
    const first = row.findIndex((v) => v < 200)
    if (first < 1) return null
    const paper = Math.max(...row.slice(0, first))
    const ink = Math.min(...row.slice(first, first + 24))
    const span = paper - ink
    // (the rule's band: the run of pixels darker than the paper by a tenth of the span; its edges: those of it lighter than the
    // ink by a tenth)
    let a = first
    while (a > 0 && row[a - 1] < paper - 0.1 * span) a--
    let b = first
    while (b + 1 < W && row[b + 1] < paper - 0.1 * span) b++
    const dark = []
    for (let i = a; i <= b; i++) if (row[i] <= ink + 0.1 * span) dark.push(i)
    const lo = dark[0] ?? a,
      hi = dark.at(-1) ?? b
    return {
      W,
      H,
      y,
      paper: Math.round(paper),
      ink: Math.round(ink),
      band: b - a + 1,
      edges: [lo - a, b - hi],
      profile: row.slice(Math.max(0, a - 2), b + 3).map(Math.round),
      at: { x: a, y },
    }
  }, buf.toString('base64'))
  if (!r) return null
  const dpr = clip.width ? r.W / clip.width : 1
  return { ...r, css: { x: clip.x + r.at.x / dpr, y: clip.y + r.at.y / dpr } }
}
/** a close-up of the page round (x, y) CSS px, `w` x `h` of them, at the device's pixels each drawn 8 x 8, as a PNG at `path` */
async function pvCloseUp(page, x, y, w, h, path) {
  const buf = await page.screenshot({
    clip: { x: Math.max(0, x - w / 2), y: Math.max(0, y - h / 2), width: w, height: h },
  })
  const b64 = await page.evaluate(async (s) => {
    const bytes = Uint8Array.from(atob(s), (c) => c.charCodeAt(0))
    const bmp = await createImageBitmap(new Blob([bytes], { type: 'image/png' }))
    const c = new OffscreenCanvas(bmp.width * 8, bmp.height * 8)
    const x2 = c.getContext('2d')
    x2.imageSmoothingEnabled = false
    x2.drawImage(bmp, 0, 0, c.width, c.height)
    const blob = await c.convertToBlob({ type: 'image/png' })
    const u = new Uint8Array(await blob.arrayBuffer())
    let bin = ''
    for (let i = 0; i < u.length; i += 0x8000) bin += String.fromCharCode(...u.subarray(i, i + 0x8000))
    return btoa(bin)
  }, buf.toString('base64'))
  ;(await import('node:fs')).writeFileSync(path, Buffer.from(b64, 'base64'))
}
await check(
  'previews: a kept panel zoomed to its most is drawn at the device’s pixels on both panes (2x): each canvas of its image backed by its shown size times the device pixel ratio, the figure’s rule an edge of one device pixel (not the pane’s drawing scaled up); the drawing it replaced let go when it is zoomed again; its cost (pixels, the time from the gesture’s last event to the sharp drawing in place)',
  async () => {
    const out = {}
    const { page, context, errors } = await chromeLaid('s5-links', { ui: 'zh-CN' }, { dpr: 2 })
    try {
      for (const side of ['left', 'right']) {
        const k0 = await pvKeep(page, side, 'figure.1')
        assert(k0?.img, `${side}: not kept`)
        // (the crop's replacements watched: when the sharp drawing came, after the gesture's last wheel)
        await page.evaluate(() => {
          const kv = document.querySelector('.axt-pv-kept:not([data-axt-out]) .axt-pv-kv')
          window.__swaps = []
          window.__lastWheel = 0
          new MutationObserver((rs) => {
            for (const r of rs)
              window.__swaps.push({ t: performance.now(), added: r.addedNodes.length, gone: r.removedNodes.length })
          }).observe(kv, { childList: true })
          kv.addEventListener('wheel', () => {
            window.__lastWheel = performance.now()
          })
        })
        await pvPinch(page, k0.img.left + k0.img.w / 2, k0.img.top + k0.img.h / 2, 60, -40, 0)
        await pvSettled(page)
        await page.mouse.move(2, 300)
        await page.waitForTimeout(400)
        const k = await pvKept(page)
        const backing = await pvBacking(page)
        const rule = await pvRule(page)
        const t = await page.evaluate(() => ({ swaps: window.__swaps, last: window.__lastWheel }))
        const sharp = t.swaps.filter((s) => s.t >= t.last).at(-1)
        out[side] = {
          pct: k.pct,
          img: [Math.round(k.img.w), Math.round(k.img.h)],
          backing,
          px: k.px,
          mib: +((k.px * 4) / 2 ** 20).toFixed(1),
          sharpMs: sharp ? Math.round(sharp.t - t.last) : null,
          // (each replacement one mutation that takes the old drawing out and puts the new in: no frame without a drawing)
          swaps: t.swaps.map((s) => `${s.added}/${s.gone}`),
          rule: rule && { ink: rule.ink, paper: rule.paper, band: rule.band, edges: rule.edges, profile: rule.profile },
        }
        if (PV_SHOTS && rule) {
          mkdirSync(PV_SHOTS, { recursive: true })
          await page.screenshot({ path: join(PV_SHOTS, `most-figure-${side}.png`) })
          await pvCloseUp(page, rule.css.x + 4, rule.css.y, 32, 16, join(PV_SHOTS, `most-figure-${side}-edge-8x.png`))
        }
        // (zoomed again: drawn again, the drawing it replaced let go at once)
        await page.evaluate(() => {
          window.__was = [...document.querySelectorAll('.axt-pv-kept:not([data-axt-out]) .axt-pv-kv canvas')]
        })
        await pvPinch(page, k.img.left + k.img.w / 2, k.img.top + k.img.h / 2, 6, 40, 0)
        await pvSettled(page)
        out[side].heldAfterZoom = await page.evaluate(() => window.__was.reduce((a, c) => a + c.width * c.height, 0))
        await pvClose(page)
      }
      const bad = []
      for (const side of ['left', 'right']) {
        const o = out[side]
        if (o.pct !== '300%') bad.push(`${side}: not at its most`)
        if (!pvBacked(o.backing)) bad.push(`${side}: drawn at fewer pixels than shown`)
        if (!(o.rule && o.rule.ink <= 60 && o.rule.edges.every((e) => e <= 1))) bad.push(`${side}: the rule smeared`)
        if (o.heldAfterZoom !== 0) bad.push(`${side}: ${o.heldAfterZoom} pixels held by the drawing replaced`)
        if (!o.swaps.every((s) => s === '1/1')) bad.push(`${side}: a replacement not in one mutation`)
      }
      assert(!bad.length, `${bad.join('; ')} ${JSON.stringify(out)}`)
      assert(!errors.length, errors.join('; '))
    } finally {
      await context.close()
    }
    return out
  },
)
await check(
  'previews: a kept panel stays whole inside the one rule when the reader’s window shrinks: its place clamped again, a size past the new most brought down to it and drawn again at it, its × reachable; growing back moves nothing',
  async () => {
    const out = {}
    const inside = (k) =>
      k.box.left >= 8 - 0.5 && k.box.top >= 52 - 0.5 && k.box.right <= k.W - 8 + 0.5 && k.box.bottom <= k.H - 8 + 0.5
    const { page, context, errors } = await chromeLaid('s5-links', { ui: 'zh-CN' })
    try {
      // (a figure at its most, dragged to the window's foot and right, then the window made smaller than it)
      const k0 = await pvKeep(page, 'right', 'figure.1')
      assert(k0?.img, 'figure: not kept')
      await pvPinch(page, k0.img.left + k0.img.w / 2, k0.img.top + k0.img.h / 2, 60, -40, 900)
      await pvSettled(page)
      const k1 = await pvDragTo(page, 'br')
      await page.setViewportSize({ width: 1000, height: 640 })
      await page.waitForTimeout(900)
      await pvSettled(page).catch(() => {})
      const k2 = await pvKept(page)
      const x = await page.evaluate(() => {
        const r = document.querySelector('.axt-pv-kept:not([data-axt-out]) .axt-pv-x').getBoundingClientRect()
        const cx = r.left + r.width / 2,
          cy = r.top + r.height / 2
        return { cx, cy, hit: !!document.elementFromPoint(cx, cy)?.closest('.axt-pv-x') }
      })
      const backing = await pvBacking(page)
      out.zoomed = {
        before: { pct: k1.pct, box: k1.box },
        after: { pct: k2.pct, box: k2.box, img: [Math.round(k2.img.w), Math.round(k2.img.h)], W: k2.W, H: k2.H },
        x,
        backing,
      }
      if (PV_SHOTS) {
        mkdirSync(PV_SHOTS, { recursive: true })
        await page.screenshot({ path: join(PV_SHOTS, 'resize-zoomed-after.png') })
      }
      assert(inside(k2), `zoomed: past the rule after the shrink ${JSON.stringify(out.zoomed)}`)
      // (its most at the new window: the room less its padding and one pixel a segment, mostScale)
      assert(
        k2.img.w <= k2.W - 2 * 8 - 2 * 10 - 1 + 1 && k2.img.h <= k2.H - 52 - 8 - 2 * 10 - 1 + 1,
        `zoomed: not brought down to the new most ${JSON.stringify(out.zoomed)}`,
      )
      assert(Number.parseFloat(k2.pct) < Number.parseFloat(k1.pct), `zoomed: its size kept ${k1.pct} -> ${k2.pct}`)
      assert(pvBacked(backing), `zoomed: not drawn again at its new size ${JSON.stringify(backing)}`)
      assert(
        x.cx > 0 && x.cx < k2.W && x.cy > 0 && x.cy < k2.H && x.hit,
        `zoomed: its × out of reach ${JSON.stringify(x)}`,
      )
      await page.mouse.move(x.cx, x.cy)
      await page.waitForTimeout(200)
      await page.mouse.click(x.cx, x.cy)
      await page.waitForTimeout(500)
      assert(!(await pvKept(page)), 'zoomed: its × did not close it')
      // (a panel at its opening size, at the window's corner, the window shrunk again: its place alone moved; then grown back:
      // nothing moves)
      const t0 = await pvKeep(page, 'left', 'table.1')
      assert(t0?.img, 'table: not kept')
      const t1 = await pvDragTo(page, 'br')
      await page.setViewportSize({ width: 900, height: 600 })
      await page.waitForTimeout(700)
      const t2 = await pvKept(page)
      await page.setViewportSize({ width: 1400, height: 900 })
      await page.waitForTimeout(700)
      const t3 = await pvKept(page)
      out.opening = {
        before: { pct: t1.pct, box: t1.box },
        shrunk: { pct: t2.pct, box: t2.box, W: t2.W, H: t2.H },
        grown: { pct: t3.pct, box: t3.box },
      }
      if (PV_SHOTS) await page.screenshot({ path: join(PV_SHOTS, 'resize-opening-grown.png') })
      assert(inside(t2) && t2.pct === t1.pct, `opening: ${JSON.stringify(out.opening)}`)
      assert(
        Math.abs(t3.box.left - t2.box.left) < 0.5 && Math.abs(t3.box.top - t2.box.top) < 0.5 && t3.pct === t2.pct,
        `opening: moved as the window grew ${JSON.stringify(out.opening)}`,
      )
      await pvClose(page)
      assert(!errors.length, errors.join('; '))
    } finally {
      await context.close()
    }
    return out
  },
)
// ---------------------------------------------------------------- a kept panel both ways, and resized by its rim (ninth prototype)
/** the kept panel's box inside the one rule (half a px for rounding) */
const pvInside = (k) =>
  k.box.left >= 8 - 0.5 && k.box.top >= 52 - 0.5 && k.box.right <= k.W - 8 + 0.5 && k.box.bottom <= k.H - 8 + 0.5
/** which limit holds a kept panel at its most: 300 %, the room's height or its width (less its padding and margins) */
const pvBound = (k) =>
  k.pct === '300%' ? '300%' : k.img.h >= k.H - 80 - 3 ? 'height' : k.img.w >= k.W - 36 - 3 ? 'width' : null
/** the kept panel's shorter side, its padding included */
const pvSide = (k) => Math.min(k.box.right - k.box.left, k.box.bottom - k.box.top)
/** the point 3 px outside the kept panel's edge or corner `edge` (n, s, e, w, nw, ne, sw, se), its box `b` */
const pvRimPoint = (b, edge) => [
  edge.includes('w') ? b.left - 3 : edge.includes('e') ? b.right + 3 : (b.left + b.right) / 2,
  edge.includes('n') ? b.top - 3 : edge.includes('s') ? b.bottom + 3 : (b.top + b.bottom) / 2,
]
/** the corner `c` (nw, ne, sw, se) of a box */
const pvCorner = (b, c) => [c.includes('w') ? b.left : b.right, c.includes('n') ? b.top : b.bottom]
const pvDist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1])
/** a mouse's drag from a to b in `steps` moves, as a person makes one */
async function pvDragFromTo(page, a, b, steps = 14) {
  await page.mouse.move(a[0], a[1], { steps: 3 })
  await page.waitForTimeout(60)
  await page.mouse.down()
  await page.mouse.move(b[0], b[1], { steps })
  await page.mouse.up()
  await page.waitForTimeout(150)
}
/** what a press at (x, y) reaches: the rim's zone, the ×, the chip, the panel or anything else */
const pvHit = (page, x, y) =>
  page.evaluate(
    ([x, y]) => {
      const e = document.elementFromPoint(x, y)
      const rim = e?.closest('.axt-pv-rim')
      if (rim) return `rim:${rim.dataset.axtEdge}`
      return e?.closest('.axt-pv-x')
        ? 'close'
        : e?.closest('.axt-pv-chip')
          ? 'chip'
          : e?.closest('.axt-pv-kept')
            ? 'panel'
            : 'other'
    },
    [x, y],
  )
/** each corner of the rim, the window's corner a panel is parked at for a drag on it (its opposite corner there, the room before
 *  it), and that opposite corner */
const PV_PARK = { nw: 'br', ne: 'bl', sw: 'tr', se: 'tl' }
const PV_OPP = { nw: 'se', ne: 'sw', sw: 'ne', se: 'nw' }
/** each zone of the rim and the system's cursor on it */
const PV_CURSOR = {
  n: 'ns-resize',
  s: 'ns-resize',
  e: 'ew-resize',
  w: 'ew-resize',
  nw: 'nwse-resize',
  se: 'nwse-resize',
  ne: 'nesw-resize',
  sw: 'nesw-resize',
}
await check(
  'previews: a kept panel both ways about its default (the owner’s approved ninth prototype): per kind its least (its shorter side 96 px, or its opening size where its strip is under it, drawn at no more pixels than shown) and its most at 1400 x 900; under the default by a Ctrl-wheel and by -, the chip there in glass, its press and 0 back to the default; under reduced motion - at once; no zoom wheel left to the page',
  async () => {
    const out = { kinds: {} }
    const { page, context, errors } = await chromeLaid('s5-links', { ui: 'zh-CN' })
    try {
      await pvWheelWatch(page)
      for (const [side, dest] of [
        ['right', 'figure.1'],
        ['left', 'figure.1'],
        ['left', 'table.1'],
        ['right', 'section.2'],
        ['right', 'equation.1'],
        ['right', 'Hfootnote.1'],
      ]) {
        const k0 = await pvKeep(page, side, dest)
        assert(k0?.img, `${side} ${dest}: not kept`)
        await pvPinch(page, k0.img.left + k0.img.w / 2, k0.img.top + k0.img.h / 2, 60, 40, 600)
        await pvSettled(page)
        const lo = await pvKept(page)
        const backing = await pvBacking(page)
        await pvPinch(page, lo.img.left + lo.img.w / 2, lo.img.top + lo.img.h / 2, 80, -40, 600)
        const hi = await pvKept(page)
        const row = {
          opened: k0.pct,
          openedSide: Math.round(pvSide(k0)),
          least: lo.pct,
          leastSide: Math.round(pvSide(lo)),
          leastPx: lo.px,
          most: hi.pct,
          by: pvBound(hi),
        }
        out.kinds[`${side} ${dest}`] = row
        // (the least: its shorter side 96 px, a pixel a segment for rounding; or, where it opened under that, its opening size)
        assert(
          pvSide(k0) < 96 + 0.5
            ? lo.pct === k0.pct && Math.abs(pvSide(lo) - pvSide(k0)) <= 1
            : Math.abs(pvSide(lo) - 96) <= 2,
          `${side} ${dest}: least ${JSON.stringify(row)}`,
        )
        assert(
          pvBacked(backing),
          `${side} ${dest}: at its least drawn at other pixels than shown ${JSON.stringify(backing)}`,
        )
        assert(row.by && pvInside(hi), `${side} ${dest}: most ${JSON.stringify(row)}`)
        await pvClose(page)
      }
      // (under the default on the left's figure: three Ctrl-wheel notches out, settled, the chip glass with the pointer on the
      // panel; its press back to the default, then - twice, then 0)
      const f0 = await pvKeep(page, 'left', 'figure.1')
      assert(f0?.img, 'left figure: not kept')
      await pvPinch(page, f0.img.left + f0.img.w / 2, f0.img.top + f0.img.h / 2, 3, 40, 600)
      await pvSettled(page)
      const f1 = await pvKept(page)
      const b1 = await pvBacking(page)
      await page.mouse.move(f1.img.left + f1.img.w * 0.6, f1.img.top + f1.img.h * 0.85)
      await page.waitForTimeout(1500)
      const ghost = (await pvKept(page)).chip
      out.under = { opened: f0.pct, under: f1.pct, w: [f0.img.w, f1.img.w], chip: ghost, px: f1.px, backing: b1 }
      assert(f1.img.w < f0.img.w * 0.8 && ghost === 'ghost' && pvBacked(b1), `under ${JSON.stringify(out.under)}`)
      const cb = await page.evaluate(() => {
        const r = document.querySelector('.axt-pv-kept:not([data-axt-out]) .axt-pv-chip').getBoundingClientRect()
        return { x: r.left + r.width / 2, y: r.top + r.height / 2 }
      })
      await page.mouse.move(cb.x, cb.y)
      await page.waitForTimeout(200)
      await page.mouse.click(cb.x, cb.y)
      await page.waitForTimeout(600)
      const f2 = await pvKept(page)
      out.press = { w: f2.img.w, pct: f2.pct, chip: f2.chip }
      assert(
        Math.abs(f2.img.w - f0.img.w) <= 1 && f2.pct === f0.pct && f2.chip === 'none',
        `press ${JSON.stringify(out.press)}`,
      )
      await page.evaluate(() => document.querySelector('.axt-pv-kept:not([data-axt-out])').focus())
      const keyTo = async (k) => {
        await page.keyboard.press(k)
        await page.waitForTimeout(400)
        return (await pvKept(page)).img.w
      }
      const minus = await keyTo('-'),
        minus2 = await keyTo('-'),
        zero = await keyTo('0')
      out.keys = { minus, minus2, zero }
      assert(
        Math.abs(minus - f0.img.w / 1.1) <= 2 &&
          Math.abs(minus2 - f0.img.w / 1.21) <= 2 &&
          Math.abs(zero - f0.img.w) <= 1,
        `keys ${JSON.stringify(out.keys)}`,
      )
      await page.emulateMedia({ reducedMotion: 'reduce' })
      await page.evaluate(() => document.querySelector('.axt-pv-kept:not([data-axt-out])').focus())
      const before = (await pvKept(page)).img.w
      await page.keyboard.press('-')
      const at = (await pvKept(page)).img.w
      out.reduced = { before, at }
      assert(Math.abs(at - before / 1.1) <= 2, `reduced ${JSON.stringify(out.reduced)}`)
      await page.keyboard.press('0')
      await page.emulateMedia({ reducedMotion: 'no-preference' })
      await pvClose(page)
      out.wheels = await page.evaluate(() => window.__zwn)
      assert(out.wheels.all > 0 && out.wheels.open === 0, `a zoom wheel left to the page ${JSON.stringify(out.wheels)}`)
      assert((await pvKept(page)) === null, 'a kept panel left')
      assert(!errors.length, errors.join('; '))
    } finally {
      await context.close()
    }
    return out
  },
)
// ---------------------------------------------------------------- a kept panel's picture whole at every frame of a zoom
/** from now on, on every frame (requestAnimationFrame) until pvFramesRead: the kept panel's percentage, its image's box, its
 *  crop's box as shown (its transform included), the union of its segments' boxes as shown, and whether its drawing is scaled */
const pvFramesWatch = (page) =>
  page.evaluate(() => {
    const w = { on: true, list: [] }
    window.__pvf = w
    const box = (b) => [b.left, b.top, b.right, b.bottom]
    const tick = () => {
      if (!w.on) return
      const pv = document.querySelector('.axt-pv-kept:not([data-axt-out])')
      const kv = pv?.querySelector('.axt-pv-kv')
      const crop = kv?.querySelector(':scope > .axt-pv-crop')
      const segs = crop
        ? [...crop.querySelectorAll(':scope > .axt-pv-seg')].map((s) => box(s.getBoundingClientRect()))
        : []
      if (segs.length)
        w.list.push({
          pct: pv.querySelector('.axt-pv-chip')?.textContent ?? null,
          scaled: crop.style.transform !== '',
          kv: box(kv.getBoundingClientRect()),
          crop: box(crop.getBoundingClientRect()),
          segs: [
            Math.min(...segs.map((s) => s[0])),
            Math.min(...segs.map((s) => s[1])),
            Math.max(...segs.map((s) => s[2])),
            Math.max(...segs.map((s) => s[3])),
          ],
        })
      requestAnimationFrame(tick)
    }
    requestAnimationFrame(tick)
  })
const pvFramesRead = (page) =>
  page.evaluate(() => {
    window.__pvf.on = false
    return window.__pvf.list
  })
/** the frames read: how many, how many scaled, the percentage at the first and the last, and the frames whose drawing as shown is
 *  not its image's box: the crop's own box (its paper, a fading window's mask, the dim's filter) or its segments' union more than
 *  1 px off the image's box on any side, either way (short of it, a band left blank; past it, a part of the drawing cut by the
 *  box, whose overflow is hidden); the worst of them by that distance, with the crop's share of the box's width and height */
function pvCover(frames) {
  const bad = []
  for (const f of frames) {
    const off = Math.max(...[0, 1, 2, 3].flatMap((i) => [Math.abs(f.crop[i] - f.kv[i]), Math.abs(f.segs[i] - f.kv[i])]))
    if (off > 1)
      bad.push({
        pct: f.pct,
        off: +off.toFixed(1),
        across: +((f.crop[2] - f.crop[0]) / (f.kv[2] - f.kv[0])).toFixed(3),
        down: +((f.crop[3] - f.crop[1]) / (f.kv[3] - f.kv[1])).toFixed(3),
      })
  }
  bad.sort((a, b) => b.off - a.off)
  return {
    frames: frames.length,
    scaled: frames.filter((f) => f.scaled).length,
    pcts: [frames[0]?.pct ?? null, frames.at(-1)?.pct ?? null],
    bad: bad.length,
    worst: bad[0] ?? null,
  }
}
/** the share of the kept panel's image's width its ink reaches, read from the screen (its screenshot decoded in the page): the
 *  rightmost column with a pixel off the paper (luma, Rec. 709, under 230: a glyph's edge drawn smaller is lighter than its
 *  stem), under its top 24 CSS px (the chip and the × stand over its top corners); its screenshot at `shot` where given */
async function pvInkAcross(page, shot = null) {
  const clip = await page.evaluate(() => {
    const b = document.querySelector('.axt-pv-kept:not([data-axt-out]) .axt-pv-kv').getBoundingClientRect()
    return { x: b.left, y: b.top, width: b.width, height: b.height }
  })
  const buf = await page.screenshot({ clip, ...(shot ? { path: shot } : {}) })
  return page.evaluate(async (b64) => {
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))
    const bmp = await createImageBitmap(new Blob([bytes], { type: 'image/png' }))
    const c = new OffscreenCanvas(bmp.width, bmp.height)
    const x = c.getContext('2d')
    x.drawImage(bmp, 0, 0)
    const d = x.getImageData(0, 0, bmp.width, bmp.height).data
    const luma = (k) => 0.2126 * d[k] + 0.7152 * d[k + 1] + 0.0722 * d[k + 2]
    let right = -1
    for (let j = Math.round(24 * devicePixelRatio); j < bmp.height; j++)
      for (let i = bmp.width - 1; i > right; i--)
        if (luma((j * bmp.width + i) * 4) < 230) {
          right = i
          break
        }
    return +((right + 1) / bmp.width).toFixed(3)
  }, buf.toString('base64'))
}
/** WebKit's gesture events on the kept panel's image, as Safari sends a trackpad's pinch: its start, a change to `scale` (from the
 *  start), and its end where `end` */
const pvGesture = (page, scale, end) =>
  page.evaluate(
    ([scale, end]) => {
      const kv = document.querySelector('.axt-pv-kept:not([data-axt-out]) .axt-pv-kv')
      const r = kv.getBoundingClientRect()
      const ev = (type, s) => {
        const e = new Event(type, { bubbles: true, cancelable: true })
        Object.assign(e, { scale: s, clientX: r.left + r.width / 2, clientY: r.top + r.height / 2 })
        kv.dispatchEvent(e)
      }
      if (scale !== null) {
        ev('gesturestart', 1)
        ev('gesturechange', scale)
      }
      if (end) ev('gestureend', scale ?? 1)
    },
    [scale, end],
  )
/** whether this browser makes a Touch (WebKit's has no constructor, and Firefox's touch events are off without a touch screen:
 *  there the two fingers' reading is held by its unit rows and by the panes' rows of Chromium's own touches) */
const pvTouchable = (page) =>
  page.evaluate(() => {
    try {
      new Touch({ identifier: 0, target: document.body })
      return true
    } catch {
      return false
    }
  })
/** two touch pointers on the kept panel's image, their spread from 80 px to 80 `k` px about its middle in six moves, a frame
 *  apart, then held two frames and lifted (each finger's pointer event first and then its touch event, in a browser's order) */
const pvTouchZoom = (page, k) =>
  page.evaluate(async (k) => {
    const kv = document.querySelector('.axt-pv-kept:not([data-axt-out]) .axt-pv-kv')
    const r = kv.getBoundingClientRect()
    const y = r.top + r.height / 2,
      x = r.left + r.width / 2
    const at = new Map()
    const touch = (id) => new Touch({ identifier: id, target: kv, clientX: at.get(id) ?? 0, clientY: y })
    const p = (type, id, px) => {
      if (px !== null) at.set(id, px)
      kv.dispatchEvent(
        new PointerEvent(`pointer${type}`, {
          pointerId: id,
          pointerType: 'touch',
          isPrimary: id === 11,
          clientX: at.get(id),
          clientY: y,
          bubbles: true,
          button: 0,
        }),
      )
      const changed = [touch(id)]
      if (type === 'up') at.delete(id)
      kv.dispatchEvent(
        new TouchEvent(`touch${type === 'down' ? 'start' : type === 'up' ? 'end' : 'move'}`, {
          bubbles: true,
          touches: [...at.keys()].map(touch),
          changedTouches: changed,
        }),
      )
    }
    const frame = () => new Promise((f) => requestAnimationFrame(() => f()))
    p('down', 11, x - 40)
    p('down', 12, x + 40)
    for (let i = 1; i <= 6; i++) {
      p('move', 12, x - 40 + 80 * (1 + ((k - 1) * i) / 6))
      await frame()
    }
    await frame()
    await frame()
    p('up', 12, null)
    p('up', 11, null)
  }, k)
await check(
  'previews: a kept panel’s picture whole at every frame of a zoom, made smaller as made larger (the owner’s look at staging, 2026-12-01: a section’s panel made smaller showed its picture over the left part of its box, cut, white beside it, for 200 to 700 ms until drawn again): by a Ctrl-wheel, WebKit’s gesture, a key’s step, a drag on its rim, two touch pointers and the window shrunk, on a section’s fading window and on a figure, the crop’s own box and its segments’ the image’s box within 1 px on each side at every frame, neither short of it (a blank band) nor past it (a part cut by the box); held smaller, its ink as far across as the drawing made at that scale; at rest drawn at its size',
  async () => {
    const out = { rows: {} }
    const { page, context, errors } = await chromeLaid('s5-links', { ui: 'zh-CN' })
    const bad = []
    /** one row: the frames of `act` read until the drawing is drawn again at its size, then its canvases' pixels */
    const row = async (name, act) => {
      await pvFramesWatch(page)
      const extra = await act()
      // (its last step's first frame past: a settle read before it would read the step before)
      await page.waitForTimeout(60)
      await waitFor(page, () => window.__pvf.list.some((f) => f.scaled), null, 3000).catch(() => {})
      await pvSettled(page)
      await page.waitForTimeout(80)
      const r = { ...pvCover(await pvFramesRead(page)), backed: pvBacked(await pvBacking(page)), ...(extra ?? {}) }
      out.rows[name] = r
      if (!r.scaled) bad.push(`${name}: no frame scaled (the row zoomed nothing)`)
      if (r.bad) bad.push(`${name}: ${r.bad} frames not the image's box, the worst ${JSON.stringify(r.worst)}`)
      if (!r.backed) bad.push(`${name}: at rest not drawn at its size`)
    }
    const centre = async () => {
      const k = await pvKept(page)
      return [k.img.left + k.img.w / 2, k.img.top + k.img.h / 2]
    }
    try {
      for (const [side, dest] of [
        ['right', 'section.2'],
        ['left', 'figure.1'],
      ]) {
        const at = `${side} ${dest}`
        const k0 = await pvKeep(page, side, dest)
        assert(k0?.img, `${at}: not kept`)
        // (a wheel's pinch: six notches up, then nine down, past the default)
        await row(`${at}: Ctrl-wheel larger`, async () => pvPinch(page, ...(await centre()), 6, -40, 0))
        await row(`${at}: Ctrl-wheel smaller`, async () => pvPinch(page, ...(await centre()), 9, 40, 0))
        // (WebKit's gesture: larger, then smaller, held there and read from the screen against the drawing made at that scale
        // once it ends: the same picture, soft while held. Not against the one before it: a translation's text drawn at another
        // size reaches its own share across, 0.946 at 89 % and 0.922 at 53 % on the section)
        await row(`${at}: WebKit gesture larger`, async () => {
          await pvGesture(page, 1.5, false)
          await page.waitForTimeout(120)
          await pvGesture(page, null, true)
        })
        await page.mouse.move(2, 300)
        await page.waitForTimeout(300)
        if (PV_SHOTS) mkdirSync(PV_SHOTS, { recursive: true })
        const shot = (n) => (PV_SHOTS ? join(PV_SHOTS, `kept-${side}-${dest}-${n}.png`) : null)
        await row(`${at}: WebKit gesture smaller`, async () => {
          await pvGesture(page, 0.6, false)
          await page.waitForTimeout(300)
          const held = await pvInkAcross(page, shot('held-smaller'))
          await pvGesture(page, null, true)
          return { ink: { held } }
        })
        const ink = out.rows[`${at}: WebKit gesture smaller`].ink
        ink.drawn = await pvInkAcross(page, shot('drawn-smaller'))
        // (either way: short of it, a band blank; past it, a part of the drawing cut by the box)
        if (!(Math.abs(ink.held - ink.drawn) <= 0.02))
          bad.push(`${at}: held smaller, its ink across ${ink.held} of its box (${ink.drawn} once drawn at that scale)`)
        // (a key's step: + twice, then - three times)
        await page.evaluate(() => document.querySelector('.axt-pv-kept:not([data-axt-out])').focus())
        await row(`${at}: key + larger`, async () => {
          await page.keyboard.press('+')
          await page.waitForTimeout(200)
          await page.keyboard.press('+')
        })
        await row(`${at}: key - smaller`, async () => {
          for (let i = 0; i < 3; i++) {
            await page.keyboard.press('-')
            await page.waitForTimeout(200)
          }
        })
        // (its rim: the bottom-right corner dragged out, held, released; then in)
        await pvDragTo(page, 'tl')
        const rim = async (dx, dy) => {
          const k = await pvKept(page)
          const [x, y] = pvRimPoint(k.box, 'se')
          await page.mouse.move(x, y, { steps: 3 })
          await page.waitForTimeout(60)
          await page.mouse.down()
          await page.mouse.move(x + dx, y + dy, { steps: 10 })
          await page.waitForTimeout(200)
          await page.mouse.up()
        }
        await row(`${at}: rim larger`, () => rim(120, 60))
        await row(`${at}: rim smaller`, () => rim(-160, -80))
        // (two touch pointers: spread to 1.5 times, then to 0.6; under a coarse pointer no panel is kept, a tap opens the sheet)
        if (await pvTouchable(page)) {
          await row(`${at}: two fingers larger`, () => pvTouchZoom(page, 1.5))
          await row(`${at}: two fingers smaller`, () => pvTouchZoom(page, 0.6))
        } else out.rows[`${at}: two fingers`] = 'no Touch made here'
        // (the window shrunk under a panel at its most, at the window's foot and right: brought down to the new most)
        if (side === 'right') {
          await pvPinch(page, ...(await centre()), 60, -40, 0)
          await pvSettled(page)
          await pvDragTo(page, 'br')
          await row(`${at}: the window shrunk`, () => page.setViewportSize({ width: 1000, height: 640 }))
          await page.setViewportSize({ width: 1400, height: 900 })
          await page.waitForTimeout(400)
        }
        await pvClose(page)
      }
      assert(!bad.length, `${bad.join('; ')} ${JSON.stringify(out)}`)
      assert(!errors.length, errors.join('; '))
    } finally {
      await context.close()
    }
    return out
  },
)
await check(
  'previews: a kept panel resized by its rim (the owner’s approved ninth prototype): each corner out to its most and in to its least, the opposite corner held to a pixel, its proportions kept, the chip glass under the default; each edge, the size following the pointer along its axis, the opposite edge’s midpoint held; drawn again at its size once released; the system’s cursor on each zone and held over the reader while a drag runs; a drag in a band never moves it, one inside never resizes it; from 8 px outside to 3 px inside each top corner a press reaches the rim alone (nothing closed, nothing reset), the × and the chip still take their own; the chip never woken from the rim; a touch on the rim does nothing; no drag reaches the page',
  async () => {
    const out = { corners: {}, edges: {} }
    const { page, context, errors } = await chromeLaid('s5-links', { ui: 'zh-CN' })
    try {
      await pvWheelWatch(page)
      // (each side rounded up to a whole pixel at each size: the two ratios within that rounding of each other, 1 the bound)
      const ratioOff = (k, k0) => {
        const r0 = k0.img.w / k0.img.h
        return Math.abs(k.img.w / k.img.h - r0) / ((1 + r0) * (1 / k0.img.h + 1 / k.img.h))
      }
      for (const c of ['nw', 'ne', 'sw', 'se']) {
        const k0 = await pvKeep(page, 'right', 'figure.1')
        assert(k0?.img, `${c}: not kept`)
        const kp = await pvDragTo(page, PV_PARK[c])
        const fixed0 = pvCorner(kp.box, PV_OPP[c])
        const p0 = pvRimPoint(kp.box, c)
        const hit = await pvHit(page, p0[0], p0[1])
        await pvDragFromTo(page, p0, [
          p0[0] + (c.includes('w') ? -1200 : 1200),
          p0[1] + (c.includes('n') ? -1200 : 1200),
        ])
        const hi = await pvKept(page)
        await pvSettled(page)
        const backing = await pvBacking(page)
        const p1 = pvRimPoint(hi.box, c)
        await pvDragFromTo(page, p1, [
          p1[0] + (c.includes('w') ? 1500 : -1500),
          p1[1] + (c.includes('n') ? 1500 : -1500),
        ])
        const lo = await pvKept(page)
        await page.mouse.move(lo.img.left + lo.img.w * 0.6, lo.img.top + lo.img.h * 0.85)
        await page.waitForTimeout(1500)
        const chip = (await pvKept(page)).chip
        const row = {
          hit,
          opened: k0.pct,
          most: hi.pct,
          by: pvBound(hi),
          least: lo.pct,
          leastBox: [Math.round(lo.box.right - lo.box.left), Math.round(lo.box.bottom - lo.box.top)],
          fixed: [fixed0, pvCorner(hi.box, PV_OPP[c]), pvCorner(lo.box, PV_OPP[c])].map((p) => p.map(Math.round)),
          ratioOff: [ratioOff(hi, kp), ratioOff(lo, kp)].map((x) => +x.toFixed(2)),
          chip,
          mostPx: hi.px,
        }
        out.corners[c] = row
        assert(hit === `rim:${c}`, `${c}: the rim not hit 3 px outside ${JSON.stringify(row)}`)
        assert(row.by && pvInside(hi), `${c}: dragged out, not at its most ${JSON.stringify(row)}`)
        assert(
          pvDist(pvCorner(hi.box, PV_OPP[c]), fixed0) <= 1 && pvDist(pvCorner(lo.box, PV_OPP[c]), fixed0) <= 1,
          `${c}: the opposite corner moved ${JSON.stringify(row)}`,
        )
        assert(Math.abs(pvSide(lo) - 96) <= 2, `${c}: dragged in, not at its least ${JSON.stringify(row)}`)
        assert(
          row.ratioOff.every((x) => x <= 1),
          `${c}: its proportions changed ${JSON.stringify(row)}`,
        )
        assert(chip === 'ghost', `${c}: under the default, chip ${chip}`)
        assert(pvBacked(backing), `${c}: at its most not drawn again at its size ${JSON.stringify(backing)}`)
        await pvClose(page)
      }
      for (const e of ['n', 's', 'e', 'w']) {
        const k0 = await pvKeep(page, 'right', 'figure.1')
        assert(k0?.img, `${e}: not kept`)
        let k = await pvDragTo(page, { n: 'bl', s: 'tl', e: 'tl', w: 'tr' }[e])
        // (away from the window's walls along the other axis, so that the held midpoint has room)
        const m = [(k.box.left + k.box.right) / 2, (k.box.top + k.box.bottom) / 2]
        await pvDragFromTo(page, m, e === 'n' || e === 's' ? [m[0] + 300, m[1]] : [m[0], m[1] + 120], 6)
        k = await pvKept(page)
        const midOf = (b) =>
          e === 'n'
            ? [(b.left + b.right) / 2, b.bottom]
            : e === 's'
              ? [(b.left + b.right) / 2, b.top]
              : e === 'e'
                ? [b.left, (b.top + b.bottom) / 2]
                : [b.right, (b.top + b.bottom) / 2]
        const m0 = midOf(k.box),
          p = pvRimPoint(k.box, e)
        const d = { n: [0, -90], s: [0, 90], e: [90, 0], w: [-90, 0] }[e]
        await pvDragFromTo(page, p, [p[0] + d[0], p[1] + d[1]])
        const k2 = await pvKept(page)
        const m1 = midOf(k2.box)
        const grew =
          e === 'n' || e === 's'
            ? k2.box.bottom - k2.box.top - (k.box.bottom - k.box.top)
            : k2.box.right - k2.box.left - (k.box.right - k.box.left)
        const row = { from: k.pct, to: k2.pct, mid: [m0, m1].map((q) => q.map((v) => +v.toFixed(1))), grew }
        out.edges[e] = row
        assert(pvDist(m0, m1) <= 1, `${e}: the opposite edge's midpoint moved ${JSON.stringify(row)}`)
        assert(Math.abs(grew - 90) <= 2, `${e}: the size did not follow the pointer ${JSON.stringify(row)}`)
        assert(ratioOff(k2, k) <= 1, `${e}: its proportions changed ${JSON.stringify(row)}`)
        await pvClose(page)
      }
      // (the cursor on each zone, a little under the default so that the chip stands in its corner, in glass)
      const c0 = await pvKeep(page, 'right', 'figure.1')
      assert(c0?.img, 'cursor: not kept')
      await pvPinch(page, c0.img.left + c0.img.w / 2, c0.img.top + c0.img.h / 2, 3, 40, 600)
      // (in the window's middle: every zone and each top corner's diagonal inside the window)
      const cm = await pvKept(page)
      await pvDragFromTo(
        page,
        [(cm.box.left + cm.box.right) / 2, (cm.box.top + cm.box.bottom) / 2],
        [cm.W / 2, (cm.H + 52) / 2],
        6,
      )
      let k = await pvKept(page)
      const scrolls = [await pvScrollTop(page, 'left'), await pvScrollTop(page, 'right')]
      out.cursors = {}
      for (const edge of Object.keys(PV_CURSOR)) {
        const pt = pvRimPoint(k.box, edge)
        await page.mouse.move(pt[0], pt[1], { steps: 2 })
        await page.waitForTimeout(200)
        const r = await page.evaluate(([x, y]) => {
          const el = document.elementFromPoint(x, y)
          return { cursor: getComputedStyle(el).cursor, edge: el.closest('.axt-pv-rim')?.dataset.axtEdge ?? null }
        }, pt)
        out.cursors[edge] = { ...r, chip: (await pvKept(page)).chip }
      }
      assert(
        Object.entries(PV_CURSOR).every(
          ([edge, cur]) => out.cursors[edge].edge === edge && out.cursors[edge].cursor === cur,
        ),
        `cursors ${JSON.stringify(out.cursors)}`,
      )
      assert(out.cursors.nw.chip === 'ghost', `the chip woke on the rim beside it: ${out.cursors.nw.chip}`)
      // (from 8 px outside to 3 px inside each top corner, along its diagonal: the rim alone)
      out.topCorners = {}
      for (const [name, base, dir] of [
        ['ne', [k.box.right, k.box.top], [-1, 1]],
        ['nw', [k.box.left, k.box.top], [1, 1]],
      ]) {
        const hits = []
        for (const t of [-8, -5, -2, 0, 2, 3]) hits.push(await pvHit(page, base[0] + dir[0] * t, base[1] + dir[1] * t))
        out.topCorners[name] = hits
      }
      assert(
        out.topCorners.ne.every((h) => h === 'rim:ne') && out.topCorners.nw.every((h) => h === 'rim:nw'),
        `top corners ${JSON.stringify(out.topCorners)}`,
      )
      // (real presses 2 px inside each top corner: nothing closed, nothing reset; the × and the chip still take their own)
      const pressed0 = await pvKept(page)
      for (const pt of [
        [k.box.right - 2, k.box.top + 2],
        [k.box.left + 2, k.box.top + 2],
      ]) {
        await page.mouse.move(pt[0], pt[1], { steps: 2 })
        await page.mouse.down()
        await page.mouse.up()
        await page.waitForTimeout(300)
      }
      const pressed1 = await pvKept(page)
      const own = await page.evaluate(() => {
        const at = (s) => {
          const r = document.querySelector(`.axt-pv-kept:not([data-axt-out]) ${s}`).getBoundingClientRect()
          return [r.left + r.width / 2, r.top + r.height / 2]
        }
        return { x: at('.axt-pv-x'), chip: at('.axt-pv-chip') }
      })
      out.presses = {
        before: pressed0.pct,
        after: pressed1?.pct ?? null,
        x: await pvHit(page, ...own.x),
        chip: await pvHit(page, ...own.chip),
      }
      assert(
        pressed1 && pressed1.pct === pressed0.pct && out.presses.x === 'close' && out.presses.chip === 'chip',
        `presses ${JSON.stringify(out.presses)}`,
      )
      // (a drag on the e band, the pointer then far to the panel's left over the page: its cursor held there and the reader's
      // root marked while it runs, live; nothing marked after. The mark's cost: one style pass of the reader, read in the page)
      k = await pvKept(page)
      const pe = pvRimPoint(k.box, 'e')
      await page.mouse.move(pe[0], pe[1], { steps: 2 })
      await page.mouse.down()
      const far = [k.box.left - 150, (k.box.top + k.box.bottom) / 2]
      await page.mouse.move(far[0], far[1], { steps: 6 })
      const held = await page.evaluate(([x, y]) => {
        const el = document.elementFromPoint(x, y)
        return {
          on: el.closest('.axt-pv-kept') ? 'panel' : el.tagName,
          cursor: getComputedStyle(el).cursor,
          mark: document.querySelector('.axt-reader')?.dataset.axtResizing ?? null,
          chip: document.querySelector('.axt-pv-kept:not([data-axt-out])')?.dataset.axtChip ?? null,
        }
      }, far)
      await page.mouse.up()
      await page.waitForTimeout(300)
      held.after = await page.evaluate(() => document.querySelector('.axt-reader')?.dataset.axtResizing ?? null)
      held.markMs = await page.evaluate(() => {
        const r = document.querySelector('.axt-reader')
        const far = document.querySelector('#left .page')
        getComputedStyle(far).cursor
        const t0 = performance.now()
        r.dataset.axtResizing = 'ew-resize'
        getComputedStyle(far).cursor
        const t1 = performance.now()
        delete r.dataset.axtResizing
        getComputedStyle(far).cursor
        return [+(t1 - t0).toFixed(2), +(performance.now() - t1).toFixed(2)]
      })
      out.held = held
      assert(
        held.on !== 'panel' &&
          held.cursor === 'ew-resize' &&
          held.mark === 'ew-resize' &&
          held.chip === 'live' &&
          held.after === null,
        `held ${JSON.stringify(held)}`,
      )
      // (a drag on the e band across its axis: nothing moves or grows; a drag inside: moved at its size)
      await page.waitForTimeout(1500)
      k = await pvKept(page)
      const pb = pvRimPoint(k.box, 'e')
      await pvDragFromTo(page, pb, [pb[0], pb[1] + 80], 6)
      const kb = await pvKept(page)
      const mid = [(kb.box.left + kb.box.right) / 2, (kb.box.top + kb.box.bottom) / 2]
      await pvDragFromTo(page, mid, [mid[0] - 80, mid[1] + 40], 6)
      const ki = await pvKept(page)
      const boxOf = (q) => [q.box.left, q.box.top, q.box.right - q.box.left, q.box.bottom - q.box.top].map(Math.round)
      out.band = { before: boxOf(k), band: boxOf(kb), inside: boxOf(ki) }
      assert(
        out.band.band.every((v, i) => v === out.band.before[i]),
        `a drag in the band moved or resized it ${JSON.stringify(out.band)}`,
      )
      assert(
        out.band.inside[0] === out.band.band[0] - 80 &&
          out.band.inside[1] === out.band.band[1] + 40 &&
          out.band.inside[2] === out.band.band[2] &&
          out.band.inside[3] === out.band.band[3],
        `a drag inside did not move it at its size ${JSON.stringify(out.band)}`,
      )
      // (a touch on the rim: nothing)
      out.touch = await page.evaluate(() => {
        const pv = document.querySelector('.axt-pv-kept:not([data-axt-out])')
        const rim = pv.querySelector('.axt-pv-rim[data-axt-edge="se"]')
        const r0 = pv.getBoundingClientRect()
        const p = (type, x, y) =>
          rim.dispatchEvent(
            new PointerEvent(type, {
              pointerId: 21,
              pointerType: 'touch',
              isPrimary: true,
              clientX: x,
              clientY: y,
              bubbles: true,
              cancelable: true,
              button: 0,
            }),
          )
        p('pointerdown', r0.right + 3, r0.bottom + 3)
        p('pointermove', r0.right + 63, r0.bottom + 63)
        p('pointerup', r0.right + 63, r0.bottom + 63)
        const r1 = pv.getBoundingClientRect()
        return { before: [r0.left, r0.top, r0.width, r0.height], after: [r1.left, r1.top, r1.width, r1.height] }
      })
      assert(
        out.touch.after.every((v, i) => Math.abs(v - out.touch.before[i]) < 0.5),
        `a touch on the rim ${JSON.stringify(out.touch)}`,
      )
      // (no drag reached the page: no selection made, neither pane scrolled, the page not zoomed, no zoom wheel left to it)
      out.page = {
        scrolls: [scrolls, [await pvScrollTop(page, 'left'), await pvScrollTop(page, 'right')]],
        selection: await page.evaluate(() => getSelection()?.toString().length ?? 0),
        vv: (await pvKept(page)).vv,
        wheels: await page.evaluate(() => window.__zwn),
      }
      assert(
        out.page.scrolls[0].every((v, i) => v === out.page.scrolls[1][i]) &&
          out.page.selection === 0 &&
          out.page.vv === 1 &&
          out.page.wheels.open === 0,
        `the page reached ${JSON.stringify(out.page)}`,
      )
      await pvClose(page)
      assert(!errors.length, errors.join('; '))
    } finally {
      await context.close()
    }
    return out
  },
)
await check(
  'previews: a kept panel in a window smaller than its default: brought down to what fits, under the default, to its least at the lowest, its × in reach and closing it; grown back nothing grows, and the chip offers the default again',
  async () => {
    const out = {}
    const { page, context, errors } = await chromeLaid('s5-links', { ui: 'zh-CN' })
    try {
      const k0 = await pvKeep(page, 'right', 'figure.1')
      assert(k0?.img, 'figure: not kept')
      const w0 = k0.box.right - k0.box.left,
        h0 = k0.box.bottom - k0.box.top
      // (a window whose room is four fifths of the panel's default each way)
      await page.setViewportSize({ width: Math.round(w0 * 0.8 + 16), height: Math.round(h0 * 0.8 + 60) })
      await page.waitForTimeout(900)
      await pvSettled(page).catch(() => {})
      const k1 = await pvKept(page)
      const backing = await pvBacking(page)
      // (a window under its least: 160 x 170)
      await page.setViewportSize({ width: 160, height: 170 })
      await page.waitForTimeout(900)
      const k2 = await pvKept(page)
      const x = await page.evaluate(() => {
        const r = document.querySelector('.axt-pv-kept:not([data-axt-out]) .axt-pv-x').getBoundingClientRect()
        const cx = r.left + r.width / 2,
          cy = r.top + r.height / 2
        return {
          box: [r.left, r.top, r.right, r.bottom],
          cx,
          cy,
          hit: !!document.elementFromPoint(cx, cy)?.closest('.axt-pv-x'),
        }
      })
      out.smaller = {
        opened: k0.pct,
        fit: k1.pct,
        box: [Math.round(w0), Math.round(h0)],
        W: k1.W,
        H: k1.H,
        inside: pvInside(k1),
      }
      out.tiny = { pct: k2.pct, side: Math.round(pvSide(k2)), box: k2.box, x }
      assert(
        Number.parseFloat(k1.pct) < Number.parseFloat(k0.pct) && pvInside(k1),
        `smaller ${JSON.stringify(out.smaller)}`,
      )
      assert(pvBacked(backing), `smaller: not drawn again at its size ${JSON.stringify(backing)}`)
      assert(Math.abs(pvSide(k2) - 96) <= 2, `tiny: not at its least ${JSON.stringify(out.tiny)}`)
      assert(
        x.box[0] >= 0 && x.box[1] >= 0 && x.box[2] <= 160 && x.box[3] <= 170 && x.hit,
        `tiny: its × out of reach ${JSON.stringify(out.tiny)}`,
      )
      // (grown back: nothing grows; the chip glass on the panel under the default, its press back to it)
      await page.setViewportSize({ width: 1400, height: 900 })
      await page.waitForTimeout(900)
      const k3 = await pvKept(page)
      await page.mouse.move(k3.img.left + k3.img.w / 2, k3.img.top + k3.img.h / 2 + 10)
      await page.waitForTimeout(400)
      const chip = (await pvKept(page)).chip
      await page.evaluate(() => document.querySelector('.axt-pv-kept:not([data-axt-out]) .axt-pv-chip').click())
      await page.waitForTimeout(700)
      const k4 = await pvKept(page)
      out.grown = { pct: k3.pct, chip, pressed: k4.pct }
      assert(k3.pct === k2.pct && chip === 'ghost' && k4.pct === k0.pct, `grown ${JSON.stringify(out.grown)}`)
      // (its × closes it, in a window under its least as anywhere)
      await page.setViewportSize({ width: 160, height: 170 })
      await page.waitForTimeout(900)
      if (PV_SHOTS) await page.screenshot({ path: join(PV_SHOTS, 'tiny-window.png') })
      const x2 = await page.evaluate(() => {
        const r = document.querySelector('.axt-pv-kept:not([data-axt-out]) .axt-pv-x').getBoundingClientRect()
        return [r.left + r.width / 2, r.top + r.height / 2]
      })
      await page.mouse.move(x2[0], x2[1])
      await page.waitForTimeout(200)
      await page.mouse.click(x2[0], x2[1])
      await page.waitForTimeout(500)
      assert(!(await pvKept(page)), 'tiny: its × did not close it')
      assert(!errors.length, errors.join('; '))
    } finally {
      await context.close()
    }
    return out
  },
)
// (AXT_SHOTS=<dir>: the kept panel's shots in the cases of the approved prototype's own, at its window, 1512 x 818 at 2x: the
// section window's chip in its three states and the whole panel, light and dark; the figure and the table zoomed to their most
// from each pane, light, and from the right dark; the note at its most at 1512 and at 2560 x 1440; the narrow sheet, dark)
await check('previews: the kept panel’s zoom shot beside the approved prototype’s cases (AXT_SHOTS)', async () => {
  if (!PV_SHOTS) return 'skipped: no AXT_SHOTS'
  mkdirSync(PV_SHOTS, { recursive: true })
  const shot = (page, name, clip) => page.screenshot({ path: join(PV_SHOTS, `${name}.png`), ...(clip ? { clip } : {}) })
  const dark = (page) => page.evaluate(() => window.__c.controller.setPrefs({ theme: 'dark', dim: true }))
  const light = (page) => page.evaluate(() => window.__c.controller.setPrefs({ theme: 'light', dim: false }))
  const most = async (page, side, dest) => {
    const k0 = await pvKeep(page, side, dest)
    if (!k0?.img) throw new Error(`${side} ${dest}: not kept`)
    await pvPinch(page, k0.img.left + k0.img.w / 2, k0.img.top + k0.img.h / 2, 60, -40, 900)
    return pvKept(page)
  }
  const out = {}
  const wide = await chromeLaid('s5-links', { ui: 'zh-CN' }, { viewport: { width: 1512, height: 818 }, dpr: 2 })
  try {
    const { page } = wide
    for (const theme of ['light', 'dark']) {
      if (theme === 'dark') await dark(page)
      // (the section window, zoomed a little past its opening size, its chip in each state)
      const k0 = await pvKeep(page, 'right', 'section.2')
      await pvPinch(page, k0.img.left + k0.img.w * 0.7, k0.img.top + k0.img.h * 0.7, 3, -40, 700)
      const k = await pvKept(page)
      const strip = {
        x: k.box.left - 8,
        y: k.box.top - 8,
        width: Math.min(k.box.right - k.box.left + 16, 774),
        height: 64,
      }
      // (live: a gesture kept running by wheels of no net change, every 40 ms, while the shot is taken)
      await page.evaluate(() => {
        const kv = document.querySelector('.axt-pv-kept:not([data-axt-out]) .axt-pv-kv')
        const r = kv.getBoundingClientRect()
        let d = 0.5
        window.__live = setInterval(() => {
          d = -d
          kv.dispatchEvent(
            new WheelEvent('wheel', {
              deltaY: d,
              ctrlKey: true,
              bubbles: true,
              cancelable: true,
              clientX: r.left + r.width / 2,
              clientY: r.top + r.height / 2,
            }),
          )
        }, 40)
      })
      await page.mouse.move(k.box.right - 30, k.box.bottom - 30)
      await page.waitForTimeout(300)
      const live = (await pvKept(page)).chip
      await shot(page, `section-${theme}-live`, strip)
      await page.evaluate(() => clearInterval(window.__live))
      await page.waitForTimeout(1600)
      const ghost = (await pvKept(page)).chip
      await shot(page, `section-${theme}-ghost`, strip)
      await shot(page, `section-${theme}-panel`, {
        x: k.box.left - 20,
        y: k.box.top - 20,
        width: k.box.right - k.box.left + 40,
        height: k.box.bottom - k.box.top + 40,
      })
      const c = await page.evaluate(() => {
        const r = document.querySelector('.axt-pv-kept .axt-pv-chip').getBoundingClientRect()
        return { x: r.right + 16, y: r.top + r.height / 2 + 8 }
      })
      await page.mouse.move(c.x, c.y)
      await page.waitForTimeout(300)
      const awake = (await pvKept(page)).chip
      await shot(page, `section-${theme}-awake`, strip)
      out[`section ${theme}`] = { pct: k.pct, live, ghost, awake }
      await pvClose(page)
      // (the figure and the table at their most, from the left pane and from the right)
      for (const dest of ['figure.1', 'table.1'])
        for (const side of theme === 'light' ? ['left', 'right'] : ['right']) {
          const m = await most(page, side, dest)
          await page.mouse.move(m.box.right - 30, m.box.bottom - 30)
          await page.waitForTimeout(300)
          await shot(page, `grow-${dest.split('.')[0]}-${side}-${theme}`)
          out[`grow ${dest} ${side} ${theme}`] = {
            pct: m.pct,
            img: [Math.round(m.img.w), Math.round(m.img.h)],
            px: m.px,
          }
          await pvClose(page)
        }
    }
    await light(page)
    const n = await most(page, 'right', 'Hfootnote.1')
    await page.mouse.move(n.box.right - 30, n.box.bottom - 30)
    await page.waitForTimeout(300)
    await shot(page, 'small-note-1512')
    out['note 1512'] = { pct: n.pct }
  } finally {
    await wide.context.close()
  }
  const big = await chromeLaid('s5-links', { ui: 'zh-CN' }, { viewport: { width: 2560, height: 1440 } })
  try {
    const n = await most(big.page, 'right', 'Hfootnote.1')
    await big.page.mouse.move(n.box.right - 30, n.box.bottom - 30)
    await big.page.waitForTimeout(300)
    await shot(big.page, 'small-note-2560')
    out['note 2560'] = { pct: n.pct }
  } finally {
    await big.context.close()
  }
  const narrow = await chromeLaid('s5-links', { ui: 'zh-CN' }, { viewport: { width: 390, height: 844 }, dpr: 2 })
  try {
    await dark(narrow.page)
    const f = await pvCentre(narrow.page, pvSel('right', 'figure.1'))
    await narrow.page.mouse.click(f.x, f.y)
    await narrow.page.waitForTimeout(900)
    await shot(narrow.page, 'narrow-sheet-dark')
  } finally {
    await narrow.context.close()
  }
  return out
})
// (AXT_SHOTS=<dir>: the kept panel both ways and its rim in the approved ninth prototype's own cases, at its window, 1512 x 818
// at 2x, light and dark: the right's figure parked at the window's bottom-right, its nw corner dragged out to its most and in to
// its least (the chip under the default, in glass), the least close up; an edge (e) dragged out 90 px, the held midpoint marked;
// the chip under the default after a pinch out; the note at its least)
await check(
  'previews: the kept panel both ways and its rim shot beside the approved ninth prototype’s cases (AXT_SHOTS)',
  async () => {
    if (!PV_SHOTS) return 'skipped: no AXT_SHOTS'
    mkdirSync(PV_SHOTS, { recursive: true })
    const shot = (page, name, clip) =>
      page.screenshot({ path: join(PV_SHOTS, `${name}.png`), ...(clip ? { clip } : {}) })
    const around = (k, m = 30) => ({
      x: Math.max(0, k.box.left - m),
      y: Math.max(0, k.box.top - m),
      width: Math.min(k.W, k.box.right + m) - Math.max(0, k.box.left - m),
      height: Math.min(k.H, k.box.bottom + m) - Math.max(0, k.box.top - m),
    })
    const marker = (page, x, y) =>
      page.evaluate(
        ([x, y]) => {
          const m = document.createElement('div')
          m.id = '__mk'
          Object.assign(m.style, {
            position: 'fixed',
            left: `${x - 5}px`,
            top: `${y - 5}px`,
            width: '10px',
            height: '10px',
            borderRadius: '50%',
            background: 'rgb(230 30 60 / 0.85)',
            boxShadow: '0 0 0 1.5px white',
            zIndex: 9999,
            pointerEvents: 'none',
          })
          document.body.append(m)
        },
        [x, y],
      )
    const unmark = (page) => page.evaluate(() => document.getElementById('__mk')?.remove())
    const out = {}
    const wide = await chromeLaid('s5-links', { ui: 'zh-CN' }, { viewport: { width: 1512, height: 818 }, dpr: 2 })
    try {
      const { page } = wide
      for (const theme of ['light', 'dark']) {
        if (theme === 'dark') await page.evaluate(() => window.__c.controller.setPrefs({ theme: 'dark', dim: true }))
        // (the nw corner out to the most, then in to the least)
        const k0 = await pvKeep(page, 'right', 'figure.1')
        if (!k0?.img) throw new Error(`${theme}: figure not kept`)
        const kp = await pvDragTo(page, 'br')
        const p0 = pvRimPoint(kp.box, 'nw')
        await pvDragFromTo(page, p0, [p0[0] - 1200, p0[1] - 1200])
        await pvSettled(page)
        let k = await pvKept(page)
        await page.mouse.move(k.img.left + k.img.w * 0.5, k.img.top + k.img.h * 0.6)
        await page.waitForTimeout(1500)
        await shot(page, `rim-most-nw-${theme}`)
        out[`most ${theme}`] = k.pct
        const p1 = pvRimPoint(k.box, 'nw')
        await pvDragFromTo(page, p1, [p1[0] + 1500, p1[1] + 1500])
        await pvSettled(page)
        k = await pvKept(page)
        await page.mouse.move(k.img.left + k.img.w * 0.6, k.img.top + k.img.h * 0.85)
        await page.waitForTimeout(1500)
        await shot(page, `rim-least-nw-${theme}`)
        await shot(page, `rim-least-close-${theme}`, around(k, 17))
        out[`least ${theme}`] = { pct: k.pct, chip: k.chip, box: [k.box.right - k.box.left, k.box.bottom - k.box.top] }
        await pvClose(page)
        // (an edge: e, 90 px out, the panel's opposite midpoint marked)
        await pvKeep(page, 'right', 'figure.1')
        k = await pvDragTo(page, 'tl')
        const m = [(k.box.left + k.box.right) / 2, (k.box.top + k.box.bottom) / 2]
        await pvDragFromTo(page, m, [m[0], m[1] + 120], 6)
        k = await pvKept(page)
        const pe = pvRimPoint(k.box, 'e')
        await pvDragFromTo(page, pe, [pe[0] + 90, pe[1]])
        await pvSettled(page)
        const ke = await pvKept(page)
        await marker(page, ke.box.left, (ke.box.top + ke.box.bottom) / 2)
        await page.mouse.move(ke.img.left + ke.img.w * 0.5, ke.img.top + ke.img.h * 0.6)
        await page.waitForTimeout(400)
        await shot(page, `rim-edge-e-${theme}`)
        await unmark(page)
        out[`edge ${theme}`] = { from: k.pct, to: ke.pct }
        await pvClose(page)
        // (the chip under the default: a pinch out, the pointer on the panel away from the chip)
        const c0 = await pvKeep(page, 'right', 'figure.1')
        await pvPinch(page, c0.img.left + c0.img.w / 2, c0.img.top + c0.img.h / 2, 3, 40, 600)
        await pvSettled(page)
        k = await pvKept(page)
        await page.mouse.move(k.img.left + k.img.w * 0.6, k.img.top + k.img.h * 0.85)
        await page.waitForTimeout(1500)
        k = await pvKept(page)
        await shot(page, `chip-under-${theme}`, around(k))
        out[`under ${theme}`] = { opened: c0.pct, pct: k.pct, chip: k.chip }
        await pvClose(page)
        // (the note at its least: its opening size)
        const n0 = await pvKeep(page, 'right', 'Hfootnote.1')
        await pvPinch(page, n0.img.left + n0.img.w / 2, n0.img.top + n0.img.h / 2, 20, 40, 600)
        k = await pvKept(page)
        await page.mouse.move(k.img.left + k.img.w * 0.5, k.img.top + k.img.h * 0.5)
        await page.waitForTimeout(1500)
        k = await pvKept(page)
        await shot(page, `note-least-${theme}`, around(k))
        out[`note ${theme}`] = { opened: n0.pct, least: k.pct, chip: k.chip }
        await pvClose(page)
      }
    } finally {
      await wide.context.close()
    }
    return out
  },
)

await check(
  'previews: no hover (a touch device at a wide window, its primary pointer coarse): a tap opens the sheet, not a popover, and does not jump',
  async () => {
    const { page, context, errors } = await chromeLaid(
      's5-links',
      { ui: 'zh-CN' },
      { touch: true, viewport: { width: 1280, height: 800 } },
    )
    try {
      const hoverNone = await page.evaluate(() => matchMedia('(hover: none)').matches)
      const f = await pvCentre(page, pvSel('right', 'figure.1'))
      await page.touchscreen.tap(f.x, f.y)
      await page.waitForTimeout(800)
      const got = await page.evaluate(() => ({
        sheet: !!document.querySelector('dialog.axt-sheet[open]'),
        popover: !!document.querySelector('.axt-pv:not([data-axt-out])'),
        n: history.state?.axt?.n ?? 0,
      }))
      if (PV_SHOTS) await page.screenshot({ path: join(PV_SHOTS, 'nohover-sheet.png') })
      assert(hoverNone && got.sheet && !got.popover && got.n === 0, JSON.stringify({ hoverNone, got }))
      assert(!errors.length, errors.join('; '))
      return { hoverNone, ...got }
    } finally {
      await context.close()
    }
  },
)

await check(
  'previews: dark (the dimmed page: a crop inverted on its ground, the card raised), reduced motion (no rise in the preview’s animation), the card’s scrolled text fading at both ends as a reader meets it',
  async () => {
    const { page, context, errors } = await chromeLaid('s5-links', { ui: 'zh-CN' })
    try {
      // (the card of entry [3], long enough to scroll: the wheel over its text, both ends fading by position)
      await pvHover(page, pvSel('right', 'cite.c'))
      const at = await page.evaluate(() => {
        const r = document.querySelector('.axt-pv [data-axt-scrolls]').getBoundingClientRect()
        return { x: r.x + r.width / 2, y: r.y + r.height / 2 }
      })
      await page.mouse.move(at.x, at.y, { steps: 2 })
      await page.mouse.wheel(0, 30)
      await page.waitForTimeout(400)
      const fades = await page.evaluate(() => {
        const s = document.querySelector('.axt-pv [data-axt-scrolls]')
        return {
          ft: Number(s.style.getPropertyValue('--axt-ft')),
          fb: Number(s.style.getPropertyValue('--axt-fb')),
          tab: s.tabIndex,
          page: document.getElementById('right').scrollTop,
        }
      })
      if (PV_SHOTS) await page.screenshot({ path: join(PV_SHOTS, 'card-fades.png') })
      assert(fades.ft > 0 && fades.fb > 0 && fades.tab === 0, `the fades ${JSON.stringify(fades)}`)
      // (dark: the reader's pages dimmed)
      await page.evaluate(() => document.documentElement.setAttribute('data-axt-dim', ''))
      await pvHover(page, pvSel('right', 'figure.1'), 1200)
      const dark = await page.evaluate(() => ({
        filter: getComputedStyle(document.querySelector('.axt-pv .axt-pv-crop')).filter,
        ground: getComputedStyle(document.querySelector('.axt-pv')).backgroundColor,
      }))
      assert(/invert/.test(dark.filter) && /29, 29, 29/.test(dark.ground), `dark ${JSON.stringify(dark)}`)
      await page.evaluate(() => document.documentElement.removeAttribute('data-axt-dim'))
      // (reduced motion: the preview appears by its opacity alone)
      await page.emulateMedia({ reducedMotion: 'reduce' })
      await page.mouse.move(2, 300)
      await page.waitForTimeout(900)
      const c = await pvCentre(page, pvSel('right', 'cite.d'))
      await page.mouse.move(c.x, c.y)
      const frames = await page.evaluate(
        () =>
          new Promise((done) => {
            const look = () => {
              const pv = document.querySelector('.axt-pv:not([data-axt-out])')
              const a = pv?.getAnimations()[0]
              if (pv && a)
                done(
                  a.effect
                    .getKeyframes()
                    .map((k) =>
                      Object.keys(k).filter((x) => !['offset', 'easing', 'composite', 'computedOffset'].includes(x)),
                    ),
                )
              else if (pv) done([])
              else requestAnimationFrame(look)
            }
            look()
          }),
      )
      assert(
        frames.flat().every((p) => p === 'opacity'),
        `reduced motion keyframes ${JSON.stringify(frames)}`,
      )
      assert(!errors.length, errors.join('; '))
      return { fades, dark, frames }
    } finally {
      await context.close()
    }
  },
)

// ---------------------------------------------------------------- a reference's own links in its card (PDF-READER §20.7)
/** entry [4] of s5-links as its card shows it: its text, and its links out of the paper as the PDF makes them in the entry (a
 *  \url's, an \href's over a DOI), each at its words; the address printed with no link stays text */
const LINKER = {
  // (its source's ``…'', -- and --- shown as TeX's font sets them, format's texTyped)
  text: 'G. Linker, “Destinations that land,” Technical report, pp. 12–34, 2022 — code at https://example.invalid/code and DOI 10.5555/fx.2022.4 and a mirror at https://example.invalid/printed which links nowhere.',
  links: [
    { text: 'https://example.invalid/code', href: 'https://example.invalid/code' },
    { text: '10.5555/fx.2022.4', href: 'https://doi.org/10.5555/fx.2022.4' },
  ],
  printed: 'https://example.invalid/printed',
}
/** the card shown (a popover, else the sheet): its text, its text's anchors (each a link out as the page's are: its target and
 *  rel; nothing drawn in it but its words), and what else stands in the card beside its text */
const cardLinks = (page) =>
  page.evaluate(() => {
    const pv =
      document.querySelector('.axt-pv:not([data-axt-out]):not(.axt-pv-kept)') ??
      document.querySelector('dialog.axt-sheet[open]')
    const ref = pv?.querySelector('.axt-pv-ref')
    if (!pv || !ref) return null
    return {
      text: ref.textContent,
      links: [...ref.querySelectorAll('a')].map((a) => ({
        text: a.textContent,
        href: a.getAttribute('href'),
        target: a.target,
        rel: a.rel,
        drawn: a.children.length,
      })),
      // (the card's parts as they were before it held links: its head, its text's frame, the sheet's row of buttons)
      parts: [...pv.querySelectorAll('svg, img, .axt-pv-search, .axt-pv-title')].length,
    }
  })
/** the window's opener recorded, never followed (the reader's opener is window.open: its address, target and features) */
const stubOpen = (page) =>
  page.evaluate(() => {
    window.__opened = []
    window.open = (u, t, f) => {
      window.__opened.push([u, t, f])
      return null
    }
  })
const openedOf = (page) => page.evaluate(() => window.__opened)
/** the centre of a card's anchor by its address, or of the words `text` in its text (a range over them) */
const cardSpot = (page, href, text = null) =>
  page.evaluate(
    ([h, t]) => {
      const root =
        document.querySelector('.axt-pv:not([data-axt-out]):not(.axt-pv-kept) .axt-pv-ref') ??
        document.querySelector('dialog.axt-sheet[open] .axt-pv-ref')
      if (!root) return null
      let r = null
      if (t === null) r = root.querySelector(`a[href="${h}"]`)?.getBoundingClientRect() ?? null
      else {
        const w = document.createTreeWalker(root, NodeFilter.SHOW_TEXT)
        for (let n = w.nextNode(); n; n = w.nextNode()) {
          const k = n.data.indexOf(t)
          if (k < 0) continue
          const range = document.createRange()
          range.setStart(n, k)
          range.setEnd(n, k + t.length)
          r = range.getClientRects()[0] ?? null
          break
        }
      }
      return r ? { x: r.x + r.width / 2, y: r.y + r.height / 2 } : null
    },
    [href, text],
  )
const OPENED = (href) => [href, '_blank', 'noopener,noreferrer']
const linksAsEntry = (s) =>
  s?.text === LINKER.text &&
  s.links.length === LINKER.links.length &&
  s.links.every(
    (l, i) =>
      l.text === LINKER.links[i].text &&
      l.href === LINKER.links[i].href &&
      l.target === '_blank' &&
      l.rel === 'noopener noreferrer' &&
      l.drawn === 0,
  ) &&
  s.parts === 0

await check(
  "previews: a reference's own links live in its card (the owner's request, 2026-12-07): on each pane, under the mouse, the card's text holds the entry's \\url and its DOI's \\href as links at their words, the address printed with no link plain text; the card stays while the pointer travels to it and rests there; a click opens a link as the page's links open (a new tab, noopener), the reader's page never leaves; a click on the printed address opens nothing; nothing opens by a hover",
  async () => {
    const { page, context, errors } = await chromeLaid('s5-links', { ui: 'zh-CN' })
    const out = {}
    try {
      await stubOpen(page)
      for (const side of ['left', 'right']) {
        const from = await pvHover(page, pvSel(side, 'cite.d'), 900)
        const s = await cardLinks(page)
        assert(linksAsEntry(s), `${side}: the card ${JSON.stringify(s)}`)
        assert(!(await openedOf(page)).length, `${side}: a hover opened ${JSON.stringify(await openedOf(page))}`)
        const n0 = await page.evaluate(() => history.state?.axt?.n ?? 0)
        const href0 = await page.evaluate(() => location.href)
        // (the pointer travels from the citation to the link, a reader's pace: ten steps 30 ms apart, then rests past the linger)
        const to = await cardSpot(page, LINKER.links[0].href)
        assert(to, `${side}: no anchor to travel to`)
        for (let i = 1; i <= 10; i++) {
          await page.mouse.move(from.x + ((to.x - from.x) * i) / 10, from.y + ((to.y - from.y) * i) / 10)
          await page.waitForTimeout(30)
        }
        await page.waitForTimeout(450)
        assert(linksAsEntry(await cardLinks(page)), `${side}: the card left while the pointer went to it`)
        await page.mouse.click(to.x, to.y)
        const doi = await cardSpot(page, LINKER.links[1].href)
        if (doi) await page.mouse.click(doi.x, doi.y)
        const printed = await cardSpot(page, null, LINKER.printed)
        if (printed) await page.mouse.click(printed.x, printed.y)
        await page.waitForTimeout(300)
        const opened = await openedOf(page)
        const after = await page.evaluate(() => ({ n: history.state?.axt?.n ?? 0, href: location.href }))
        assert(
          JSON.stringify(opened) === JSON.stringify(LINKER.links.map((l) => OPENED(l.href))),
          `${side}: opened ${JSON.stringify(opened)}`,
        )
        assert(after.n === n0 && after.href === href0, `${side}: the reader's page moved ${JSON.stringify(after)}`)
        out[side] = { links: s.links.length, opened: opened.length }
        await page.evaluate(() => {
          window.__opened = []
        })
        await page.mouse.move(2, 300)
        await page.waitForTimeout(600)
      }
      assert(!errors.length, errors.join('; '))
      return out
    } finally {
      await context.close()
    }
  },
)

await check(
  "previews: a reference's own links from the keyboard: Tab from the citation goes to the card's links in the text's order, Enter opens one as the page's links open, Tab past the last goes on to the pane's next link; Esc from a link in it closes the card, the focus back on the citation",
  async () => {
    const { page, context, errors } = await chromeLaid('s5-links', { ui: 'zh-CN' })
    const out = {}
    try {
      await stubOpen(page)
      for (const side of ['left', 'right']) {
        const sel = pvSel(side, 'cite.d')
        const link = side === 'right' ? `${sel.replace(/ > \.axt-link-box$/, '')}` : sel
        await pvCentre(page, sel)
        await page.mouse.move(2, 300)
        const focus = () => page.evaluate((l) => document.querySelector(l)?.focus(), link)
        const on = () =>
          page.evaluate(
            (l) => ({
              href: document.activeElement?.getAttribute?.('href') ?? null,
              inCard: !!document.activeElement?.closest?.('.axt-pv .axt-pv-ref'),
              citation: document.activeElement === document.querySelector(l),
              card: !!document.querySelector('.axt-pv:not([data-axt-out]):not(.axt-pv-kept)'),
              ref:
                document.querySelector('.axt-pv:not([data-axt-out]):not(.axt-pv-kept) .axt-pv-ref')?.textContent ??
                null,
            }),
            link,
          )
        await focus()
        await page.waitForTimeout(700)
        const shown = await on()
        assert(shown.citation && shown.card, `${side}: the citation's focus ${JSON.stringify(shown)}`)
        const seq = []
        for (let i = 0; i < 3; i++) {
          await page.keyboard.press('Tab')
          await page.waitForTimeout(150)
          seq.push(await on())
        }
        const order = seq.slice(0, 2).map((x) => (x.inCard ? x.href : null))
        assert(
          JSON.stringify(order) === JSON.stringify(LINKER.links.map((l) => l.href)),
          `${side}: Tab went ${JSON.stringify(seq)}`,
        )
        // (on the pane's next link, the card gone: that link's own preview may show, never this one)
        assert(
          !seq[2].inCard && !seq[2].citation && seq[2].href !== null && seq[2].ref !== LINKER.text,
          `${side}: Tab past the last link ${JSON.stringify(seq[2])}`,
        )
        // (Enter on a link of the card, then Esc from it)
        await page.mouse.move(2, 300)
        await page.waitForTimeout(500)
        await focus()
        await page.waitForTimeout(700)
        await page.keyboard.press('Tab')
        await page.waitForTimeout(150)
        await page.keyboard.press('Enter')
        await page.waitForTimeout(200)
        const opened = await openedOf(page)
        await page.keyboard.press('Escape')
        await page.waitForTimeout(300)
        const esc = await on()
        assert(
          JSON.stringify(opened) === JSON.stringify([OPENED(LINKER.links[0].href)]),
          `${side}: Enter opened ${JSON.stringify(opened)}`,
        )
        assert(esc.citation && !esc.card, `${side}: after Esc ${JSON.stringify(esc)}`)
        out[side] = { order, opened: opened.length }
        await page.evaluate(() => {
          window.__opened = []
          document.activeElement?.blur?.()
        })
        await page.waitForTimeout(400)
      }
      assert(!errors.length, errors.join('; '))
      return out
    } finally {
      await context.close()
    }
  },
)

await check(
  "previews: a reference's own links under a finger and on a narrow window: the sheet a tap opens holds the entry's links at their words, the printed address plain text; a tap on a link opens it as the page's links open, the reader's page never leaves; on each pane",
  async () => {
    const out = {}
    for (const [name, page0] of [
      ['finger', { touch: true, viewport: { width: 1280, height: 800 } }],
      ['narrow', { viewport: { width: 390, height: 844 } }],
    ]) {
      const { page, context, errors } = await chromeLaid('s5-links', { ui: 'zh-CN' }, page0)
      try {
        await stubOpen(page)
        // (a narrow window shows one pane, the translation's; a finger at a wide one both)
        for (const side of name === 'narrow' ? ['right'] : ['left', 'right']) {
          const c = await pvCentre(page, pvSel(side, 'cite.d'))
          const tap = (p) => (name === 'finger' ? page.touchscreen.tap(p.x, p.y) : page.mouse.click(p.x, p.y))
          await tap(c)
          await page.waitForTimeout(700)
          const s = await cardLinks(page)
          const n0 = await page.evaluate(() => history.state?.axt?.n ?? 0)
          // (the sheet opens with its focus on its first button, as before its text held links)
          const first = await page.evaluate(
            () => document.activeElement === document.querySelector('dialog.axt-sheet[open] .axt-sheet-acts button'),
          )
          assert(
            linksAsEntry(s) && !(await openedOf(page)).length && first,
            `${name} ${side}: the sheet ${JSON.stringify(s)}, its first button focused: ${first}`,
          )
          for (const l of LINKER.links) {
            const at = await cardSpot(page, l.href)
            if (at) await tap(at)
            await page.waitForTimeout(250)
          }
          const printed = await cardSpot(page, null, LINKER.printed)
          if (printed) await tap(printed)
          await page.waitForTimeout(250)
          const opened = await openedOf(page)
          const after = await page.evaluate(() => history.state?.axt?.n ?? 0)
          assert(
            JSON.stringify(opened) === JSON.stringify(LINKER.links.map((l) => OPENED(l.href))) && after === n0,
            `${name} ${side}: opened ${JSON.stringify(opened)}, ${after - n0} jumps`,
          )
          out[`${name} ${side}`] = opened.length
          await page.keyboard.press('Escape')
          await page.waitForTimeout(400)
          await page.evaluate(() => {
            window.__opened = []
          })
        }
        assert(!errors.length, errors.join('; '))
      } finally {
        await context.close()
      }
    }
    return out
  },
)

await check(
  "previews: a reference's own links shot (AXT_SHOTS): entry [4]'s card at rest and under the pointer on its first link, light and dark, and its sheet on a narrow window",
  async () => {
    if (!PV_SHOTS) return 'no AXT_SHOTS'
    const shots = []
    const clipOf = (page) =>
      page.evaluate(() => {
        const b = document.querySelector('.axt-pv:not([data-axt-out])').getBoundingClientRect()
        return { x: Math.max(0, b.x - 24), y: Math.max(0, b.y - 40), width: b.width + 48, height: b.height + 64 }
      })
    for (const theme of ['light', 'dark']) {
      const { page, context } = await chromeLaid('s5-links', { ui: 'zh-CN' }, { dpr: 2 })
      try {
        if (theme === 'dark') {
          await page.emulateMedia({ colorScheme: 'dark' })
          await page.evaluate(() => {
            document.documentElement.setAttribute('data-theme', 'dark')
            document.documentElement.setAttribute('data-axt-dim', '')
          })
        }
        const from = await pvHover(page, pvSel('right', 'cite.d'), 900)
        const clip = await clipOf(page)
        let path = join(PV_SHOTS, `poplink-card-${theme}.png`)
        await page.screenshot({ path, clip })
        shots.push(path)
        // (the pointer on the first link of its text, where it has one; else on the same words)
        const to = (await cardSpot(page, LINKER.links[0].href)) ?? (await cardSpot(page, null, LINKER.links[0].text))
        if (to) {
          await page.mouse.move((from.x + to.x) / 2, (from.y + to.y) / 2)
          await page.mouse.move(to.x, to.y)
          await page.waitForTimeout(300)
          path = join(PV_SHOTS, `poplink-card-hover-${theme}.png`)
          await page.screenshot({ path, clip })
          shots.push(path)
        }
      } finally {
        await context.close()
      }
    }
    const { page, context } = await chromeLaid(
      's5-links',
      { ui: 'zh-CN' },
      { viewport: { width: 390, height: 844 }, dpr: 2 },
    )
    try {
      const c = await pvCentre(page, pvSel('right', 'cite.d'))
      await page.mouse.click(c.x, c.y)
      await page.waitForTimeout(800)
      const path = join(PV_SHOTS, 'poplink-sheet-narrow.png')
      await page.screenshot({ path })
      shots.push(path)
      shots.push({
        focus: await page.evaluate(() => {
          const a = document.activeElement
          return a
            ? `${a.tagName.toLowerCase()}${a.className ? `.${a.className}` : ''} ${a.getAttribute('href') ?? ''}`
            : null
        }),
      })
    } finally {
      await context.close()
    }
    return shots
  },
)

// ---------------------------------------------------------------- link previews, phase 2: a citation's cited paper
/** s5-links with its citation file named in its document (`citing`): [1] by title with an arXiv id and an abstract, [2] a DOI
 *  alone and no abstract, [3] neither id and an abstract, [4] untied (fixtures' cites.json, made by the engine's rule) */
const CITED = {
  'cite.a': {
    title: 'A Study of Reading in Two Languages',
    quiet: 'Author, Writer · 2020 · arXiv:2001.00001',
    link: 'https://arxiv.org/abs/2001.00001',
    abstract: true,
  },
  'cite.b': {
    title: 'Figures, Tables and Where They Stand: A Measure of the Page',
    quiet: 'Reader · 2021 · doi:10.5555/fx.2021.2',
    link: 'https://doi.org/10.5555/fx.2021.2',
    abstract: false,
  },
  'cite.c': { title: 'Lines, Columns', quiet: 'Typesetter, Printer, Binder +2 · 2019', link: null, abstract: true },
}
const S5 = () => indexOf['s5-links'].seg
const citesPath = () => `/api/v2/o/${citesRefOf[S5()].path}`
/** a chrome page over s5-links with its citation file named */
async function chromeCited(o = {}, page0 = {}) {
  citing.add(S5())
  return chromeLaid('s5-links', { ui: 'zh-CN', ...o }, page0)
}
const cardOf = (page) =>
  page.evaluate(() => {
    const pv = document.querySelector('.axt-pv:not([data-axt-out]):not(.axt-pv-kept)')
    if (!pv) return null
    const t = pv.querySelector('.axt-pv-title')
    const lh = t ? Number.parseFloat(getComputedStyle(t).lineHeight) : 0
    return {
      kind: pv.dataset.axtKind,
      title: t?.textContent ?? null,
      tag: t?.tagName ?? null,
      href: t?.getAttribute('href') ?? null,
      name: t?.getAttribute('aria-label') ?? null,
      lines: t && lh ? Math.round(t.getBoundingClientRect().height / lh) : 0,
      glyph: !!t?.querySelector('svg.axt-pv-ne'),
      quiet: pv.querySelector('.axt-pv-by')?.textContent ?? null,
      abstract: pv.querySelector('.axt-pv-abs')?.textContent ?? null,
      ref: pv.querySelector('.axt-pv-ref')?.textContent ?? null,
      wide:
        pv.scrollWidth <= pv.clientWidth + 1 &&
        [...pv.querySelectorAll('.axt-pv-text')].every((s) => s.scrollWidth <= s.clientWidth + 1),
      lang: [...pv.querySelectorAll('.axt-pv-title, .axt-pv-by, .axt-pv-abs')].every((e) => e.lang === 'en'),
    }
  })
const CARD_OK = (dest, s) => {
  const want = CITED[dest]
  if (!want) return s?.kind === 'card' && s.title === null && s.ref?.startsWith(ENTRY[dest])
  return (
    s?.kind === 'card' &&
    s.title?.startsWith(want.title) &&
    s.quiet === want.quiet &&
    (want.link ? s.tag === 'A' && s.href === want.link && s.glyph : s.tag === 'P' && !s.glyph) &&
    !!s.abstract === want.abstract &&
    s.ref === null &&
    s.lines >= 1 &&
    s.lines <= 2 &&
    s.wide &&
    s.lang
  )
}

await check(
  'cites: each card on each pane (the cited paper’s title, quiet line and abstract; its head alone; a plain title; the reference’s own text where nothing is tied)',
  async () => {
    const { page, context, errors } = await chromeCited()
    const seen = {}
    try {
      for (const side of ['left', 'right'])
        for (const dest of Object.keys(ENTRY)) {
          await pvHover(page, pvSel(side, dest), 900)
          const s = await cardOf(page)
          assert(CARD_OK(dest, s), `${side} ${dest}: ${JSON.stringify(s)}`)
          seen[`${side} ${dest}`] = { lines: s.lines, cut: s.name !== null }
        }
      // ([3]'s title, longer than two lines of the card, cut at a word before its glyph, its whole title the text it stands for)
      assert(!errors.length, errors.join('; '))
      return seen
    } finally {
      citing.delete(S5())
      await context.close()
    }
  },
)

await check(
  'cites: the quiet line keeps its year and identifier whole at a narrow card, the authors giving way with an ellipsis',
  async () => {
    const { page, context, errors } = await chromeCited()
    try {
      await pvHover(page, pvSel('right', 'cite.c'), 900)
      const at = (w) =>
        page.evaluate((w) => {
          const pv = document.querySelector('.axt-pv:not([data-axt-out])')
          pv.style.width = `${w}px`
          const by = pv.querySelector('.axt-pv-by').getBoundingClientRect()
          const rest = pv.querySelector('.axt-pv-rest')
          const au = pv.querySelector('.axt-pv-au')
          const r = rest.getBoundingClientRect()
          return {
            restWhole: r.right <= by.right + 0.5 && rest.scrollWidth <= rest.clientWidth + 1,
            restText: rest.textContent,
            auCut: au.scrollWidth > au.clientWidth,
            auEllipsis: getComputedStyle(au).textOverflow,
            oneLine: by.height < 20,
          }
        }, w)
      const wide = await at(416),
        narrow = await at(200)
      assert(wide.restWhole && !wide.auCut && wide.oneLine, `416: ${JSON.stringify(wide)}`)
      assert(
        narrow.restWhole &&
          narrow.auCut &&
          narrow.auEllipsis === 'ellipsis' &&
          narrow.oneLine &&
          narrow.restText === ' · 2019',
        `200: ${JSON.stringify(narrow)}`,
      )
      assert(!errors.length, errors.join('; '))
      return { wide, narrow }
    } finally {
      citing.delete(S5())
      await context.close()
    }
  },
)

/** the card's head as laid, each box from the card's own corner (x, y, width, height), and the identifier's dress */
const headOf = (page, width) =>
  page.evaluate((w) => {
    const pv = document.querySelector('.axt-pv:not([data-axt-out])') ?? document.querySelector('dialog.axt-sheet[open]')
    if (w) pv.style.width = `${w}px`
    const o = pv.getBoundingClientRect()
    const box = (sel) => {
      const b = pv.querySelector(sel)?.getBoundingClientRect()
      return b ? [b.x - o.x, b.y - o.y, b.width, b.height].map((v) => Math.round(v * 100) / 100) : null
    }
    const id = pv.querySelector('.axt-pv-aid')
    const s = getComputedStyle(id)
    const au = pv.querySelector('.axt-pv-au')
    const by = pv.querySelector('.axt-pv-by')
    const line = by.getBoundingClientRect()
    // (its content box: the padding past its end is room for the identifier's ring, no ink)
    const width = line.width - (Number.parseFloat(getComputedStyle(by).paddingInlineEnd) || 0)
    return {
      tag: id.tagName,
      href: id.getAttribute('href'),
      boxes: {
        card: [0, 0, Math.round(o.width * 100) / 100, Math.round(o.height * 100) / 100],
        title: box('.axt-pv-title'),
        au: box('.axt-pv-au'),
        rest: box('.axt-pv-rest'),
        id: box('.axt-pv-aid'),
        abstract: box('.axt-pv-textf'),
      },
      dress: [
        s.color,
        s.fontFamily,
        s.fontSize,
        s.fontWeight,
        s.lineHeight,
        s.letterSpacing,
        s.fontVariantNumeric,
        s.textDecorationLine,
        s.backgroundColor,
        s.outlineStyle,
      ],
      cursor: s.cursor,
      auCut: au.scrollWidth > au.clientWidth,
      // (the quiet line's own region on the screen, a few px round it, for a shot)
      clip: { x: line.x - 6, y: line.y - 6, width: width + 12, height: line.height + 12 },
    }
  }, width)

await check(
  'cites: the identifier at rest is the base’s: the quiet line’s boxes, dress and pixels the same whether it is a link (a host’s reader) or text (none), at the card’s width and where the authors give way',
  async () => {
    if (PV_SHOTS) mkdirSync(PV_SHOTS, { recursive: true })
    const seen = {}
    for (const reader of [false, true]) {
      const { page, context, errors } = await chromeCited(reader ? { paperAddress: true } : {})
      try {
        for (const w of [0, 200]) {
          await pvHover(page, pvSel('right', 'cite.a'), 900)
          const h = await headOf(page, w)
          await page.waitForTimeout(100)
          const png = await page.screenshot({ clip: h.clip, animations: 'disabled' })
          if (PV_SHOTS)
            writeFileSync(join(PV_SHOTS, `cites-id-rest-${reader ? 'reader' : 'none'}-${w || 'card'}.png`), png)
          seen[`${reader ? 'reader' : 'none'} ${w || 'card'}`] = { ...h, png }
        }
        assert(!errors.length, errors.join('; '))
      } finally {
        citing.delete(S5())
        await context.close()
      }
    }
    const out = {}
    for (const w of ['card', 200]) {
      const [a, b] = [seen[`none ${w}`], seen[`reader ${w}`]]
      const same = {
        boxes: JSON.stringify(a.boxes) === JSON.stringify(b.boxes),
        dress: JSON.stringify(a.dress) === JSON.stringify(b.dress),
        pixels: a.png.equals(b.png),
      }
      assert(
        same.boxes && same.dress && same.pixels,
        `${w}: ${JSON.stringify({ same, none: { ...a, png: 0 }, reader: { ...b, png: 0 } })}`,
      )
      out[w] = { tags: [a.tag, b.tag], id: b.boxes.id, auCut: b.auCut, cursor: [a.cursor, b.cursor] }
    }
    assert(out[200].auCut && !out.card.auCut, `authors cut ${JSON.stringify(out)}`)
    return out
  },
)

/** a strip of the screen beside a box (above it, after it), as a shot: the focus ring drawn there or not */
const stripsOf = async (page, r) => ({
  above: await page.screenshot({ clip: { x: r.x - 2, y: r.y - 4, width: r.width + 4, height: 3 } }),
  after: await page.screenshot({ clip: { x: r.x + r.width + 1, y: r.y - 2, width: 3, height: r.height + 4 } }),
})
/** the identifier's link in the card shown: its box on the screen, its dress, the title's ink */
const idLinkOf = (page) =>
  page.evaluate(() => {
    const pv = document.querySelector('.axt-pv:not([data-axt-out])')
    const a = pv?.querySelector('.axt-pv-aid')
    if (!a) return null
    const r = a.getBoundingClientRect()
    const s = getComputedStyle(a)
    return {
      tag: a.tagName,
      href: a.getAttribute('href'),
      target: a.getAttribute('target'),
      rel: a.getAttribute('rel'),
      title: pv.querySelector('.axt-pv-title').getAttribute('href'),
      r: { x: r.x, y: r.y, width: r.width, height: r.height },
      color: s.color,
      line: getComputedStyle(pv.querySelector('.axt-pv-by')).color,
      ink: getComputedStyle(pv.querySelector('.axt-pv-title')).color,
      decoration: s.textDecorationLine,
      cursor: s.cursor,
      outline: [s.outlineStyle, s.outlineWidth, s.outlineOffset],
      focusVisible: a.matches(':focus-visible'),
      focused: document.activeElement === a,
    }
  })

await check(
  'cites: the identifier is a link to arXiv’s abstract page where the title goes to the host’s reader: one new tab a click, a double click, a middle click, Enter; hover and focus in the card’s ink, the ring whole; a drag from beside it selects it; light and dark',
  async () => {
    const { page, context, errors } = await chromeCited({ paperAddress: true })
    await context.route('https://arxiv.org/**', (r) =>
      r.fulfill({ status: 200, contentType: 'text/html', body: '<p>arXiv</p>' }),
    )
    const opened = []
    context.on('page', (p) => opened.push(p))
    const urls = () => opened.map((p) => p.url())
    const ABS = 'https://arxiv.org/abs/2001.00001'
    const out = {}
    try {
      const before = page.url()
      const from = await pvHover(page, pvSel('right', 'cite.a'), 900)
      const rest = await idLinkOf(page)
      assert(
        rest?.tag === 'A' &&
          rest.href === ABS &&
          rest.target === '_blank' &&
          rest.rel === 'noopener noreferrer' &&
          rest.title === `${server.origin}/abs/2001.00001` &&
          rest.color === rest.line &&
          rest.decoration === 'none' &&
          rest.cursor === 'pointer',
        `at rest ${JSON.stringify(rest)}`,
      )
      const at = { x: rest.r.x + rest.r.width / 2, y: rest.r.y + rest.r.height / 2 }
      const still = await stripsOf(page, rest.r)
      // (the pointer from the citation into the card, onto the identifier)
      await page.mouse.move((from.x + at.x) / 2, (from.y + at.y) / 2)
      await page.mouse.move(at.x, at.y, { steps: 3 })
      await page.waitForTimeout(300)
      const hover = await idLinkOf(page)
      assert(
        hover.color === hover.ink &&
          hover.color !== rest.color &&
          hover.decoration === 'underline' &&
          JSON.stringify(hover.r) === JSON.stringify(rest.r),
        `hover ${JSON.stringify(hover)}`,
      )
      out.light = { rest: rest.color, hover: hover.color }
      await page.mouse.click(at.x, at.y)
      await page.waitForTimeout(800)
      out.click = urls()
      assert(opened.length === 1 && urls()[0] === ABS && page.url() === before, `click ${JSON.stringify(urls())}`)
      await page.evaluate(() => getSelection().removeAllRanges())
      await page.mouse.dblclick(at.x, at.y)
      await page.waitForTimeout(800)
      const sel = await page.evaluate(() => getSelection().toString())
      out.dblclick = { tabs: opened.length - 1, selected: sel }
      assert(opened.length === 2 && sel !== 'arXiv:2001.00001', `double click ${JSON.stringify(out.dblclick)}`)
      await page.mouse.click(at.x, at.y, { button: 'middle' })
      await page.waitForTimeout(800)
      assert(opened.length === 3 && urls().every((u) => u === ABS), `middle ${JSON.stringify(urls())}`)
      // (a drag from just past its end back across it selects it, and opens nothing)
      await page.evaluate(() => getSelection().removeAllRanges())
      await page.mouse.move(rest.r.x + rest.r.width + 6, at.y)
      await page.mouse.down()
      await page.mouse.move(rest.r.x + 1, at.y, { steps: 10 })
      await page.mouse.up()
      await page.waitForTimeout(400)
      out.drag = await page.evaluate(() => getSelection().toString())
      assert(
        out.drag === 'arXiv:2001.00001' && opened.length === 3,
        `drag ${JSON.stringify(out.drag)}, ${opened.length}`,
      )
      // (the keyboard: Tab from the title to it, its ring whole above and after it, Enter opens it)
      await page.focus('.axt-pv a.axt-pv-title')
      await page.keyboard.press('Tab')
      await page.waitForTimeout(150)
      const focus = await idLinkOf(page)
      const ring = await stripsOf(page, focus.r)
      assert(
        focus.focused &&
          focus.focusVisible &&
          focus.color === focus.ink &&
          focus.outline.join(' ') === 'solid 2px 2px' &&
          !ring.above.equals(still.above) &&
          !ring.after.equals(still.after),
        `focus ${JSON.stringify(focus)}`,
      )
      await page.keyboard.press('Enter')
      await page.waitForTimeout(800)
      assert(opened.length === 4 && urls()[3] === ABS && page.url() === before, `Enter ${JSON.stringify(urls())}`)
      // (where the authors give way and the identifier ends the line: its ring after it whole too)
      await page.keyboard.press('Escape')
      await page.waitForTimeout(400)
      await pvHover(page, pvSel('right', 'cite.a'), 900)
      await page.evaluate(() => {
        document.querySelector('.axt-pv:not([data-axt-out])').style.width = '200px'
      })
      await page.waitForTimeout(100)
      const cut = await idLinkOf(page)
      const cutStill = await stripsOf(page, cut.r)
      await page.focus('.axt-pv a.axt-pv-title')
      await page.keyboard.press('Tab')
      await page.waitForTimeout(150)
      const cutRing = await stripsOf(page, (await idLinkOf(page)).r)
      out.cut = { id: cut.r }
      assert(!cutRing.after.equals(cutStill.after) && !cutRing.above.equals(cutStill.above), `the cut line's ring`)
      // (dark: the line's ink at rest, the card's under the pointer)
      await page.keyboard.press('Escape')
      await page.emulateMedia({ colorScheme: 'dark' })
      await page.evaluate(() => {
        document.documentElement.setAttribute('data-theme', 'dark')
        document.documentElement.setAttribute('data-axt-dim', '')
      })
      const from2 = await pvHover(page, pvSel('right', 'cite.a'), 900)
      const dark = await idLinkOf(page)
      const at2 = { x: dark.r.x + dark.r.width / 2, y: dark.r.y + dark.r.height / 2 }
      await page.mouse.move((from2.x + at2.x) / 2, (from2.y + at2.y) / 2)
      await page.mouse.move(at2.x, at2.y, { steps: 3 })
      await page.waitForTimeout(300)
      const darkHover = await idLinkOf(page)
      out.dark = { rest: dark.color, hover: darkHover.color }
      assert(
        dark.color === dark.line && darkHover.color === darkHover.ink && darkHover.color !== dark.color,
        `dark ${JSON.stringify(out.dark)}`,
      )
      assert(!errors.length, errors.join('; '))
      return out
    } finally {
      citing.delete(S5())
      await context.close()
    }
  },
)

await check(
  'cites: narrow (390 × 844): the identifier’s link in the sheet, its ink where the text’s is, 24 px tall for a finger, a tap opening arXiv’s abstract page',
  async () => {
    const seen = {}
    for (const reader of [false, true]) {
      // (a finger: a touch screen with no hover, each tap a touch)
      const { page, context, errors } = await chromeCited(reader ? { paperAddress: true } : {}, {
        viewport: { width: 390, height: 844 },
        touch: true,
      })
      await context.route('https://arxiv.org/**', (r) =>
        r.fulfill({ status: 200, contentType: 'text/html', body: '<p>arXiv</p>' }),
      )
      const opened = []
      context.on('page', (p) => opened.push(p))
      try {
        const c = await pvCentre(page, pvSel('right', 'cite.a'))
        await page.touchscreen.tap(c.x, c.y)
        await page.waitForTimeout(700)
        const h = await headOf(page)
        const png = await page.screenshot({ clip: h.clip, animations: 'disabled' })
        const hits = await page.evaluate(() => {
          const a = document.querySelector('dialog.axt-sheet[open] .axt-pv-aid')
          const r = a.getBoundingClientRect()
          const cx = r.x + r.width / 2,
            cy = r.y + r.height / 2
          const on = (x, y) => document.elementFromPoint(x, y)?.closest('.axt-pv-aid') === a
          return {
            r: [r.x, r.y, r.width, r.height],
            tall: on(cx, cy - 11.5) && on(cx, cy + 11.5),
            ends: on(r.x + 1, cy - 11.5) && on(r.right - 1, cy + 11.5),
            beyond: on(cx, cy - 13) || on(cx, cy + 13),
          }
        })
        seen[reader ? 'reader' : 'none'] = { ...h, png, hits }
        if (reader) {
          // (outside the text's box, inside the 24 px target)
          await page.touchscreen.tap(hits.r[0] + hits.r[2] / 2, hits.r[1] + hits.r[3] / 2 - 11)
          await page.waitForTimeout(800)
          seen.tap = opened.map((p) => p.url())
        }
        assert(!errors.length, errors.join('; '))
      } finally {
        citing.delete(S5())
        await context.close()
      }
    }
    const [a, b] = [seen.none, seen.reader]
    assert(
      a.tag === 'SPAN' && b.tag === 'A' && b.href === 'https://arxiv.org/abs/2001.00001',
      `tags ${a.tag} ${b.tag} ${b.href}`,
    )
    assert(
      JSON.stringify(a.boxes) === JSON.stringify(b.boxes) &&
        JSON.stringify(a.dress) === JSON.stringify(b.dress) &&
        a.png.equals(b.png),
      `the sheet's line ${JSON.stringify({ none: { ...a, png: 0 }, reader: { ...b, png: 0 } })}`,
    )
    assert(b.hits.tall && b.hits.ends && !b.hits.beyond, `the target ${JSON.stringify(b.hits)}`)
    assert(
      JSON.stringify(seen.tap) === JSON.stringify(['https://arxiv.org/abs/2001.00001']),
      `tap ${JSON.stringify(seen.tap)}`,
    )
    return { id: b.boxes.id, hits: b.hits, tap: seen.tap }
  },
)

await check(
  'cites: the identifier’s link shot (AXT_SHOTS): at rest, under the pointer, focused by the keyboard, light and dark; the sheet',
  async () => {
    if (!PV_SHOTS) return 'no AXT_SHOTS'
    const shots = []
    for (const theme of ['light', 'dark']) {
      const { page, context } = await chromeCited({ paperAddress: true }, { dpr: 2 })
      try {
        if (theme === 'dark') {
          await page.emulateMedia({ colorScheme: 'dark' })
          await page.evaluate(() => {
            document.documentElement.setAttribute('data-theme', 'dark')
            document.documentElement.setAttribute('data-axt-dim', '')
          })
        }
        const from = await pvHover(page, pvSel('right', 'cite.a'), 900)
        const clip = await page.evaluate(() => {
          const b = document.querySelector('.axt-pv:not([data-axt-out])').getBoundingClientRect()
          return { x: Math.max(0, b.x - 24), y: Math.max(0, b.y - 40), width: b.width + 48, height: b.height + 64 }
        })
        const shot = async (name) => {
          const path = join(PV_SHOTS, `cites-id-${name}-${theme}.png`)
          await page.screenshot({ path, clip })
          shots.push(path)
        }
        await shot('rest')
        const r = (await idLinkOf(page)).r
        const at = { x: r.x + r.width / 2, y: r.y + r.height / 2 }
        await page.mouse.move((from.x + at.x) / 2, (from.y + at.y) / 2)
        await page.mouse.move(at.x, at.y, { steps: 3 })
        await page.waitForTimeout(300)
        await shot('hover')
        // (the pointer off the identifier, still on the card: the keyboard's focus alone)
        await page.mouse.move(clip.x + 40, r.y + r.height + 40, { steps: 3 })
        await page.focus('.axt-pv a.axt-pv-title')
        await page.keyboard.press('Tab')
        await page.waitForTimeout(200)
        await shot('focus')
      } finally {
        citing.delete(S5())
        await context.close()
      }
    }
    const { page, context } = await chromeCited(
      { paperAddress: true },
      { viewport: { width: 390, height: 844 }, dpr: 2 },
    )
    try {
      const c = await pvCentre(page, pvSel('right', 'cite.a'))
      await page.mouse.click(c.x, c.y)
      await page.waitForTimeout(800)
      const path = join(PV_SHOTS, 'cites-id-sheet.png')
      await page.screenshot({ path })
      shots.push(path)
    } finally {
      citing.delete(S5())
      await context.close()
    }
    return shots
  },
)

await check(
  'cites: the abstract scrolls inside the card, the page does not; a selection and a double click',
  async () => {
    const { page, context, errors } = await chromeCited()
    try {
      await pvHover(page, pvSel('right', 'cite.a'), 900)
      const box = await page.evaluate(() => {
        const r = document.querySelector('.axt-pv .axt-pv-text').getBoundingClientRect()
        return { x: r.x + r.width / 2, y: r.y + r.height / 2 }
      })
      await page.mouse.move(box.x, box.y, { steps: 2 })
      const pane0 = await page.evaluate(() => document.getElementById('right').scrollTop)
      for (let i = 0; i < 3; i++) {
        await page.mouse.wheel(0, 40)
        await page.waitForTimeout(150)
      }
      const s = await page.evaluate(() => {
        const t = document.querySelector('.axt-pv .axt-pv-text')
        return {
          top: t.scrollTop,
          room: t.scrollHeight - t.clientHeight,
          contain: getComputedStyle(t).overscrollBehaviorY,
          tab: t.tabIndex,
          ft: Number(t.style.getPropertyValue('--axt-ft')),
          pane: document.getElementById('right').scrollTop,
        }
      })
      assert(
        s.top > 0 && s.room > 0 && s.contain === 'contain' && s.tab === 0 && s.ft > 0 && s.pane === pane0,
        `the scroll ${JSON.stringify({ ...s, pane0 })}`,
      )
      // (a double click on the identifier selects it whole)
      const id = await page.evaluate(() => {
        const r = document.querySelector('.axt-pv .axt-pv-aid').getBoundingClientRect()
        return { x: r.x + r.width * 0.8, y: r.y + r.height / 2 }
      })
      await page.mouse.dblclick(id.x, id.y)
      await page.waitForTimeout(200)
      const sel = await page.evaluate(() => getSelection().toString())
      assert(sel === 'arXiv:2001.00001', `selected ${JSON.stringify(sel)}`)
      assert(!errors.length, errors.join('; '))
      return { ...s, pane0, sel }
    } finally {
      citing.delete(S5())
      await context.close()
    }
  },
)

await check('cites: the title opens one new tab at its address and the reader stays', async () => {
  const { page, context, errors } = await chromeCited()
  // (the new tab's arXiv page answered here: no request leaves the machine)
  await context.route('https://arxiv.org/**', (r) =>
    r.fulfill({ status: 200, contentType: 'text/html', body: '<p>arXiv</p>' }),
  )
  const opened = []
  context.on('page', (p) => opened.push(p))
  try {
    const before = page.url()
    await pvHover(page, pvSel('right', 'cite.a'), 900)
    const t = await page.evaluate(() => {
      const r = document.querySelector('.axt-pv .axt-pv-title').getBoundingClientRect()
      return { x: r.x + 20, y: r.y + r.height / 2 }
    })
    await page.mouse.click(t.x, t.y)
    await page.waitForTimeout(800)
    const urls = opened.map((p) => p.url())
    assert(
      opened.length === 1 && urls[0] === 'https://arxiv.org/abs/2001.00001' && page.url() === before,
      JSON.stringify({ urls, before, now: page.url() }),
    )
    assert(!errors.length, errors.join('; '))
    return { urls }
  } finally {
    citing.delete(S5())
    await context.close()
  }
})

await check('cites: the file is asked once, at the first hover over a citation, and nothing else leaves', async () => {
  const { page, context, errors } = await chromeCited()
  const asked = []
  page.on('request', (r) => asked.push(r.url()))
  try {
    const before = violations.length
    const path = citesPath()
    await page.waitForTimeout(1500)
    const atOpen = asked.filter((u) => u.endsWith(path)).length
    for (const dest of ['figure.1', 'table.1']) await pvHover(page, pvSel('right', dest), 600)
    const atCrops = asked.filter((u) => u.endsWith(path)).length
    for (const side of ['left', 'right'])
      for (const dest of Object.keys(ENTRY)) await pvHover(page, pvSel(side, dest), 500)
    const files = asked.filter((u) => u.endsWith(path)).length
    const other = asked.filter((u) => !u.startsWith(server.origin) && !u.startsWith('blob:') && !u.startsWith('data:'))
    assert(
      atOpen === 0 && atCrops === 0 && files === 1 && !other.length && violations.length === before,
      JSON.stringify({ atOpen, atCrops, files, other }),
    )
    assert(!errors.length, errors.join('; '))
    return { atOpen, atCrops, files, requests: asked.length }
  } finally {
    citing.delete(S5())
    await context.close()
  }
})

await check('cites: a file that fails shows the reference’s text, and the next first hover asks it again', async () => {
  const { page, context, errors } = await chromeCited()
  let n = 0
  // (a 404, our server's `gone`: a failure the reader's client does not ask again by itself, as it does a 5xx)
  await page.route(`**${citesPath()}`, (r) =>
    ++n === 1 ? r.fulfill({ status: 404, body: '{"error":"gone"}' }) : r.fallback(),
  )
  try {
    await pvHover(page, pvSel('right', 'cite.a'), 900)
    const first = await cardOf(page)
    await page.waitForTimeout(2000)
    const between = n
    await pvHover(page, pvSel('right', 'cite.a'), 900)
    const second = await cardOf(page)
    assert(first?.ref?.startsWith(ENTRY['cite.a']) && first.title === null, `first ${JSON.stringify(first)}`)
    assert(
      between === 1 && n === 2 && CARD_OK('cite.a', second),
      `asked ${between}, ${n}; second ${JSON.stringify(second)}`,
    )
    // (the browser's own line for the file this check refused, and nothing else)
    const other = errors.filter((e) => !/status of 404/.test(e))
    assert(!other.length && errors.length <= 1, errors.join('; '))
    return { asks: n }
  } finally {
    citing.delete(S5())
    await context.close()
  }
})

await check(
  'cites: narrow (390 × 844): the paper’s button first and filled, then the go-to button; the go-to button alone for a reference with no cite or a cite with no address',
  async () => {
    const { page, context, errors } = await chromeCited({}, { viewport: { width: 390, height: 844 } })
    try {
      const sheet = () =>
        page.evaluate(() => {
          const d = document.querySelector('dialog.axt-sheet[open]')
          return d
            ? {
                title: d.querySelector('.axt-pv-title')?.textContent ?? null,
                tag: d.querySelector('.axt-pv-title')?.tagName ?? null,
                buttons: [...d.querySelectorAll('button')].map((b) => [
                  b.textContent,
                  b.hasAttribute('data-axt-primary'),
                ]),
                head: (() => {
                  const h = d.querySelector('.axt-pv-head')?.getBoundingClientRect()
                  return h ? h.height : 0
                })(),
              }
            : null
        })
      const seen = {}
      for (const dest of ['cite.a', 'cite.c', 'cite.d']) {
        const c = await pvCentre(page, pvSel('right', dest))
        await page.mouse.click(c.x, c.y)
        await page.waitForTimeout(700)
        seen[dest] = await sheet()
        if (PV_SHOTS && dest !== 'cite.d') await page.screenshot({ path: join(PV_SHOTS, `cites-narrow-${dest}.png`) })
        await page.keyboard.press('Escape')
        await page.waitForTimeout(400)
      }
      assert(
        seen['cite.a']?.tag === 'P' &&
          JSON.stringify(seen['cite.a'].buttons) ===
            JSON.stringify([
              [ZH.read, true],
              [ZH.go, false],
            ]),
        `cite.a ${JSON.stringify(seen['cite.a'])}`,
      )
      assert(
        seen['cite.c']?.title && JSON.stringify(seen['cite.c'].buttons) === JSON.stringify([[ZH.go, false]]),
        `cite.c ${JSON.stringify(seen['cite.c'])}`,
      )
      assert(
        seen['cite.d']?.title === null && JSON.stringify(seen['cite.d'].buttons) === JSON.stringify([[ZH.go, false]]),
        `cite.d ${JSON.stringify(seen['cite.d'])}`,
      )
      assert(!errors.length, errors.join('; '))
      return seen
    } finally {
      citing.delete(S5())
      await context.close()
    }
  },
)

/** WCAG's contrast of two colours, each resolved by the page's canvas (any CSS colour, its alpha composited): the ink over the
 *  card's surface, the surface (96 %) over `paper`, the page it floats over (white; the dimmed page's rgb(29 29 29), D §3.12) */
const contrastIn = (page, pairs, paper) =>
  page.evaluate(
    ([pairs, paper]) => {
      const c = new OffscreenCanvas(1, 1).getContext('2d', { willReadFrequently: true })
      const rgb = (css, ground) => {
        c.clearRect(0, 0, 1, 1)
        c.fillStyle = ground ?? '#fff'
        c.fillRect(0, 0, 1, 1)
        c.fillStyle = css
        c.fillRect(0, 0, 1, 1)
        return [...c.getImageData(0, 0, 1, 1).data.slice(0, 3)]
      }
      const lum = ([r, g, b]) => {
        const f = (v) => (v / 255 <= 0.04045 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4)
        return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b)
      }
      const out = {}
      for (const [name, sel, prop, bgSel] of pairs) {
        const el = document.querySelector(sel)
        const bgEl = document.querySelector(bgSel)
        if (!el || !bgEl) continue
        const bg = rgb(getComputedStyle(bgEl).backgroundColor, paper)
        const fg = rgb(getComputedStyle(el)[prop], `rgb(${bg.join(' ')})`)
        const [a, b] = [lum(fg), lum(bg)].sort((x, y) => y - x)
        out[name] = Math.round(((a + 0.05) / (b + 0.05)) * 100) / 100
      }
      return out
    },
    [pairs, paper],
  )

await check('cites: dark and reduced motion; the inks’ contrast on the card (a reading, light and dark)', async () => {
  const { page, context, errors } = await chromeCited()
  try {
    const pairs = [
      ['title', '.axt-pv .axt-pv-title', 'color', '.axt-pv', '#right'],
      ['quiet', '.axt-pv .axt-pv-by', 'color', '.axt-pv', '#right'],
      ['abstract', '.axt-pv .axt-pv-abs', 'color', '.axt-pv', '#right'],
      ['glyph', '.axt-pv .axt-pv-ne', 'stroke', '.axt-pv', '#right'],
    ]
    await pvHover(page, pvSel('right', 'cite.a'), 900)
    const light = await contrastIn(page, pairs, '#fff')
    if (PV_SHOTS) await page.screenshot({ path: join(PV_SHOTS, 'cites-card-light.png') })
    await page.emulateMedia({ colorScheme: 'dark' })
    await page.evaluate(() => {
      document.documentElement.setAttribute('data-theme', 'dark')
      document.documentElement.setAttribute('data-axt-dim', '')
    })
    await pvHover(page, pvSel('right', 'cite.a'), 900)
    const dark = await contrastIn(page, pairs, 'rgb(29 29 29)')
    const ground = await page.evaluate(() => getComputedStyle(document.querySelector('.axt-pv')).backgroundColor)
    if (PV_SHOTS) await page.screenshot({ path: join(PV_SHOTS, 'cites-card-dark.png') })
    // (D §3.3's measured ratios: the title 16.66 and 11.75, the abstract 9.60 and 8.71, the quiet line 5.87 and 5.53; the glyph
    // as a graphic against 3:1, a reading the owner sees)
    assert(light.title >= 16 && light.abstract >= 9.3 && light.quiet >= 5.6, `light ${JSON.stringify(light)}`)
    assert(dark.title >= 11.3 && dark.abstract >= 8.3 && dark.quiet >= 5.2, `dark ${JSON.stringify(dark)} on ${ground}`)
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.mouse.move(2, 300)
    await page.waitForTimeout(900)
    const c = await pvCentre(page, pvSel('right', 'cite.b'))
    await page.mouse.move(c.x, c.y)
    const frames = await page.evaluate(
      () =>
        new Promise((done) => {
          const look = () => {
            const pv = document.querySelector('.axt-pv:not([data-axt-out])')
            const a = pv?.getAnimations()[0]
            if (pv && a)
              done(
                a.effect
                  .getKeyframes()
                  .map((k) =>
                    Object.keys(k).filter((x) => !['offset', 'easing', 'composite', 'computedOffset'].includes(x)),
                  ),
              )
            else if (pv) done([])
            else requestAnimationFrame(look)
          }
          look()
        }),
    )
    assert(
      frames.flat().every((p) => p === 'opacity'),
      `reduced motion ${JSON.stringify(frames)}`,
    )
    assert(!errors.length, errors.join('; '))
    return { light, dark, ground }
  } finally {
    citing.delete(S5())
    await context.close()
  }
})

await check('cites: the cards shot beside the approved prototype’s (AXT_SHOTS): light, dark, each kind', async () => {
  if (!PV_SHOTS) return 'no AXT_SHOTS'
  const shots = []
  for (const theme of ['light', 'dark']) {
    const { page, context } = await chromeCited({}, { dpr: 2 })
    try {
      if (theme === 'dark') {
        await page.emulateMedia({ colorScheme: 'dark' })
        await page.evaluate(() => {
          document.documentElement.setAttribute('data-theme', 'dark')
          document.documentElement.setAttribute('data-axt-dim', '')
        })
      }
      for (const [dest, name] of [
        ['cite.a', 'abstract'],
        ['cite.b', 'doi-alone'],
        ['cite.c', 'neither-id'],
        ['cite.d', 'phase1'],
      ]) {
        await pvHover(page, pvSel('right', dest), 900)
        const r = await page.evaluate(() => {
          const b = document.querySelector('.axt-pv:not([data-axt-out])').getBoundingClientRect()
          return { x: Math.max(0, b.x - 24), y: Math.max(0, b.y - 40), width: b.width + 48, height: b.height + 64 }
        })
        const path = join(PV_SHOTS, `cites-${name}-${theme}.png`)
        await page.screenshot({ path, clip: r })
        shots.push(path)
      }
    } finally {
      citing.delete(S5())
      await context.close()
    }
  }
  return shots
})

await check(
  'previews: a hover sweep over every link fetches at most one part a target page, and nothing from any other origin',
  async () => {
    const { page, context, errors } = await chromeLaid('s5-links', { ui: 'zh-CN' })
    const asked = []
    page.on('request', (r) => asked.push(r.url()))
    try {
      const before = violations.length
      for (const side of ['left', 'right'])
        for (const dest of [
          ...Object.keys(ENTRY),
          'figure.1',
          'table.1',
          'equation.1',
          'section.2',
          'Hfootnote.1',
          'theorem.1',
        ])
          await pvHover(page, pvSel(side, dest), 500)
      const parts = asked.filter((u) => /\.part(\?|$)|\/part\//.test(u))
      const twice = parts.filter((u, i) => parts.indexOf(u) !== i)
      const other = asked.filter(
        (u) => !u.startsWith(server.origin) && !u.startsWith('blob:') && !u.startsWith('data:'),
      )
      assert(!twice.length && !other.length && violations.length === before, JSON.stringify({ twice, other }))
      assert(!errors.length, errors.join('; '))
      return { requests: asked.length, parts: parts.length }
    } finally {
      await context.close()
    }
  },
)

await check(
  'previews: a jump’s room above its point is taken where the paper lets it: a point at the last page’s foot lands inside the view on either pane (s5-links)',
  async () => {
    const { page, context, errors } = await newPage({ dpr: 1 })
    try {
      await page.evaluate((u) => window.__h.open(u), indexOf['s5-links'].original)
      await waitFor(page, () => window.__h.marks.some((m) => m.what === 'drawn' && m.side === 'right' && m.page === 1))
      const got = []
      for (const side of ['left', 'right'])
        got.push(
          await page.evaluate(async (side) => {
            const p = window.__h.panes
            const n = 6,
              y = 10
            p.goTo({ page: n, dest: [null, { name: 'XYZ' }, 72, y, null] }, { side, keyboard: false, room: 72 })
            await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))
            const c = p.containerOf(side),
              el = p.pageElement(side, n),
              b = el && p.boxOf(side, n, [72, y, 72, y])
            if (!el || !b) return { side, none: true }
            const at = el.getBoundingClientRect().top + el.clientTop + b.top - c.getBoundingClientRect().top
            return {
              side,
              at: Math.round(at),
              view: c.clientHeight,
              top: c.scrollTop,
              max: c.scrollHeight - c.clientHeight,
            }
          }, side),
        )
      assert(
        got.every((g) => !g.none && g.at >= 0 && g.at <= g.view),
        `a point at the paper's end out of view: ${JSON.stringify(got)}`,
      )
      assert(!errors.length, errors.join('; '))
      return got
    } finally {
      await context.close()
    }
  },
)

await check(
  'previews: no way back without a jump:a page opened, scrolled, left alone and reloaded holds no reader state on its history entry and shows no capsule',
  async () => {
    const { page, context, errors } = await chromeLaid('s5-links', { ui: 'zh-CN' })
    try {
      await page.mouse.move(900, 400)
      for (let i = 0; i < 5; i++) {
        await page.mouse.wheel(0, 400)
        await page.waitForTimeout(200)
      }
      await page.waitForTimeout(3000)
      const s1 = await page.evaluate(() => ({
        axt: history.state?.axt ?? null,
        capsule: !!document.querySelector('button.back'),
      }))
      await page.reload()
      await page.evaluate(([n, x]) => window.__c.open(n, x), ['s5-links', { ui: 'zh-CN' }])
      await waitFor(page, () => (window.__c.reader?.probe().laidPages ?? 0) > 0, null, 25_000)
      await page.waitForTimeout(1500)
      const s2 = await page.evaluate(() => ({
        axt: history.state?.axt ?? null,
        capsule: !!document.querySelector('button.back'),
      }))
      assert(!s1.axt && !s1.capsule && !s2.axt && !s2.capsule, JSON.stringify({ s1, s2 }))
      assert(!errors.length, errors.join('; '))
      return { s1, s2 }
    } finally {
      await context.close()
    }
  },
)

await check(
  'previews: the landing on the target with a still pointer, the hover lighting nothing that slides under it; a pointer moved at 100 ms leaves the band at strength at 800 ms; the return alike; a wheel under a still pointer lights what comes under it, as before',
  async () => {
    const { page, context, errors } = await chromeLaid('s5-links', { ui: 'zh-CN' })
    const lights = () =>
      page.evaluate(() => {
        const land = [...document.querySelectorAll('.axt-land')]
        return {
          land: land.length,
          opacity: land.length ? Math.max(...land.map((e) => Number(getComputedStyle(e).opacity))) : 0,
          hover: document.querySelectorAll('.axt-hl:not(.axt-land)').length,
        }
      })
    try {
      const out = {}
      // (a press, the pointer left where it was: the panes scroll under it)
      const c = await pvCentre(page, pvSel('right', 'cite.c'))
      await page.mouse.move(c.x, c.y)
      await page.waitForTimeout(400)
      await page.mouse.down()
      await page.mouse.up()
      await page.waitForTimeout(400)
      out.still = await lights()
      await page.waitForTimeout(1700)
      out.stillAfter = await lights()
      assert(out.still.land > 0 && out.still.hover === 0, `a press, still pointer: ${JSON.stringify(out.still)}`)
      assert(
        out.stillAfter.land === 0 && out.stillAfter.hover === 0,
        `the landing ended, the pointer still: ${JSON.stringify(out.stillAfter)}`,
      )
      // (the return with the pointer still on the capsule: the place left lit, nothing hovered)
      await page.locator('button.back:not([data-out])').first().click()
      await page.waitForTimeout(400)
      out.back = await lights()
      assert(out.back.land > 0 && out.back.hover === 0, `the return: ${JSON.stringify(out.back)}`)
      await page.waitForTimeout(1800)
      // (a press, the pointer moved 100 ms after: the band still at strength at 800 ms, the hover off while it runs)
      const d = await pvCentre(page, pvSel('right', 'cite.b'))
      await page.mouse.move(d.x, d.y)
      await page.waitForTimeout(400)
      await page.mouse.down()
      await page.mouse.up()
      await page.waitForTimeout(100)
      await page.mouse.move(d.x + 40, d.y + 120, { steps: 3 })
      await page.waitForTimeout(700)
      out.moved = await lights()
      assert(
        out.moved.land > 0 && out.moved.opacity > 0.05 && out.moved.hover === 0,
        `moved at 100 ms, read at 800: ${JSON.stringify(out.moved)}`,
      )
      await page.waitForTimeout(1400)
      await page.mouse.move(d.x + 44, d.y + 124)
      await page.waitForTimeout(200)
      out.after = await lights()
      await page.locator('button.back:not([data-out])').first().click()
      await page.waitForTimeout(2200)
      // (a wheel under a still pointer: today's rule, what comes under it lit)
      const e = await pvCentre(page, '#right .page')
      await page.mouse.move(e.x, e.y)
      await page.waitForTimeout(300)
      await page.mouse.wheel(0, 120)
      await page.waitForTimeout(500)
      out.wheel = await lights()
      assert(!errors.length, errors.join('; '))
      return out
    } finally {
      await context.close()
    }
  },
)

await check(
  'landing-envelope: the landing band’s opacity over time after a press (a reading, no assertion): at 0, 300, 650, 1000 and 1700 ms, the pointer still and moved at 100 ms',
  async () => {
    const { page, context } = await chromeLaid('s5-links', { ui: 'zh-CN' })
    const out = {}
    try {
      for (const [how, dest] of [
        ['still', 'cite.c'],
        ['moved', 'cite.b'],
      ]) {
        const c = await pvCentre(page, pvSel('right', dest))
        await page.mouse.move(c.x, c.y)
        await page.waitForTimeout(400)
        const samples = page.evaluate(
          () =>
            new Promise((done) => {
              const t0 = performance.now()
              const at = [0, 300, 650, 1000, 1700]
              const got = []
              const look = () => {
                const t = performance.now() - t0
                while (at.length && t >= at[0]) {
                  const land = [...document.querySelectorAll('.axt-land')]
                  got.push([
                    at.shift(),
                    land.length ? Math.max(...land.map((e) => Number(getComputedStyle(e).opacity))) : 0,
                  ])
                }
                if (at.length) requestAnimationFrame(look)
                else done(got)
              }
              requestAnimationFrame(look)
            }),
        )
        await page.mouse.down()
        await page.mouse.up()
        if (how === 'moved') {
          await page.waitForTimeout(100)
          await page.mouse.move(c.x + 40, c.y + 120, { steps: 3 })
        }
        out[how] = (await samples).map(([t, o]) => `${t}:${Math.round(o * 100) / 100}`).join(' ')
        await page.waitForTimeout(400)
        await page.locator('button.back:not([data-out])').first().click()
        await page.waitForTimeout(2200)
      }
      return out
    } finally {
      await context.close()
    }
  },
)

await check(
  'preview-waits: the probe of waits (a reading, no assertion): each link of the paper hovered once from the left pane and the right, the time from the pointer’s entry to its preview shown, by kind',
  async () => {
    const { page, context } = await chromeLaid('s5-links', { ui: 'zh-CN' })
    const times = {}
    try {
      for (const side of ['left', 'right'])
        for (const dest of [...Object.keys(ENTRY), 'figure.1', 'table.1', 'equation.1', 'section.2', 'Hfootnote.1']) {
          await page.mouse.move(2, 300)
          await page.waitForTimeout(700)
          const c = await pvCentre(page, pvSel(side, dest))
          const t0 = await page.evaluate(() => performance.now())
          await page.mouse.move(c.x, c.y)
          const t1 = await page
            .waitForFunction(
              () => (document.querySelector('.axt-pv:not([data-axt-out])') ? performance.now() : 0),
              null,
              { timeout: 5000, polling: 'raf' },
            )
            .then(
              (h) => h.jsonValue(),
              () => null,
            )
          const kind = dest.split('.')[0]
          times[kind] = [...(times[kind] ?? []), t1 === null ? null : Math.round(t1 - t0)]
        }
      const all = Object.values(times)
        .flat()
        .filter((x) => x !== null)
        .sort((a, b) => a - b)
      const q = (p) => all[Math.min(all.length - 1, Math.floor(p * all.length))]
      return {
        byKind: times,
        p50: q(0.5),
        p95: q(0.95),
        past280: all.filter((x) => x > 280 + 50).length,
        of: all.length,
      }
    } finally {
      await context.close()
    }
  },
)

// ---------------------------------------------------------------- show, disturb, show again (link previews, as a class)
// Each kind of preview on each pane with its target in view, on a near page and on a far one (s5-links' links on pages 1, 2, 5
// and 6: PV_ROWS) is shown; then after each disturbance of PV_DISTURB it is shown again at its own link, with nothing left
// behind: no preview's surface and no kept panel in the document once the pointer has left, and as many listeners on the window,
// the document and both panes' scrollers (Chromium's own count, DOMDebugger.getEventListeners) as after the first shows. Where
// each target stood at its first show is read from its pane (in view; out of it and drawn; parked off the view; not drawn) and
// printed with the time from the pointer's entry to the preview shown (AXT_PV_TABLE=<path> writes the table). A
// new kind or a new disturbance is one row. "Nothing" is only ever a link whose target the head states none of (its jump kept).
/** [kind, destination, the page its link stands on, where the target stands from there] */
const PV_ROWS = [
  ['card', 'cite.b', 6, 'view'],
  ['card', 'cite.a', 5, 'near'],
  ['card', 'cite.a', 1, 'far'],
  ['figure', 'figure.1', 1, 'view'],
  ['figure', 'figure.1', 2, 'near'],
  ['figure', 'figure.1', 5, 'far'],
  ['figure', 'figure.2', 1, 'far'],
  ['table', 'table.1', 2, 'view'],
  ['table', 'table.1', 1, 'near'],
  ['table', 'table.1', 5, 'far'],
  ['display', 'equation.1', 1, 'view'],
  ['display', 'equation.1', 2, 'near'],
  ['display', 'equation.1', 5, 'far'],
  ['section', 'section.2', 1, 'view'],
  ['section', 'section.2', 2, 'near'],
  ['section', 'section.2', 5, 'far'],
  ['note', 'Hfootnote.1', 1, 'view'],
  ['note', 'Hfootnote.1', 2, 'near'],
  ['note', 'Hfootnote.1', 5, 'far'],
  ['none', 'theorem.1', 1, 'none'],
]
/** how long a preview may take to show after the pointer's entry before the check calls it absent, ms: a wait, never a bound
 *  of the product's (the design's: it shows once both the dwell has passed and its content is drawn) */
const PV_SHOW_MS = 6000
/** a link of s5-links on page n of a side */
const pvOn = (side, name, n) =>
  side === 'right'
    ? `#right .axt-slot[data-page-number="${n}"] a.axt-link[href="#${encodeURIComponent(JSON.stringify(name))}"] > .axt-link-box`
    : `#left .page[data-page-number="${n}"] .annotationLayer .linkAnnotation > a[href="#${name}"]`
/** a pane's page n: the right's slot, the left's PDF.js page */
const pvPageSel = (side, n) => `#${side} ${side === 'right' ? '.axt-slot' : '.page'}[data-page-number="${n}"]`
async function pvScrollTop(page, side) {
  return page.evaluate((s) => {
    let e = document.getElementById(s).querySelector('[data-page-number]')
    while (e && !(e.scrollHeight > e.clientHeight + 4 && getComputedStyle(e).overflowY !== 'visible'))
      e = e.parentElement
    return e ? e.scrollTop : -1
  }, side)
}
/** a side's pane brought to page n (its top at the view's), and the link wanted there once it is drawn */
async function pvToPage(page, side, n, sel) {
  await page.evaluate((s) => document.querySelector(s)?.scrollIntoView({ block: 'start' }), pvPageSel(side, n))
  await waitFor(page, (s) => !!document.querySelector(s), sel, 15_000)
  await page.waitForTimeout(400)
}
/** where the target's page stands on a side now */
const pvPlace = (page, side, n) =>
  page.evaluate(
    ([s, sel]) => {
      const pane = document.getElementById(s).getBoundingClientRect()
      const pg = document.querySelector(sel)
      if (!pg) return 'absent'
      const b = pg.getBoundingClientRect()
      if (b.bottom > pane.top && b.top < pane.bottom) return 'view'
      if (pg.hasAttribute('data-axt-kept')) return 'parked'
      return pg.querySelector(s === 'right' ? '.axt-slot-view canvas' : 'canvas') ? 'drawn' : 'undrawn'
    },
    [side, pvPageSel(side, n)],
  )
/** the pointer off every link, and the previews gone (the one shown faded out) */
async function pvAway(page) {
  await page.mouse.move(2, 300)
  return page
    .waitForFunction(() => !document.querySelector('.axt-pv:not(.axt-pv-kept)'), null, { timeout: 3000, polling: 50 })
    .then(
      () => true,
      () => false,
    )
}
/** the row's link hovered, the preview waited for (PV_SHOW_MS; a link with no target: the dwell and more) */
async function pvShowAt(page, side, row) {
  const [kind, dest, n] = row
  const sel = pvOn(side, dest, n)
  await pvAway(page)
  if (!(await page.evaluate((s) => !!document.querySelector(s), sel))) await pvToPage(page, side, n, sel)
  const c = await pvCentre(page, sel)
  if (!c) return { ok: false, why: 'no link' }
  const t0 = Date.now()
  await page.mouse.move(c.x, c.y, { steps: 3 })
  if (kind === 'none') await page.waitForTimeout(1200)
  else
    await page
      .waitForFunction(() => !!document.querySelector('.axt-pv:not([data-axt-out]):not(.axt-pv-kept)'), null, {
        timeout: PV_SHOW_MS,
        polling: 50,
      })
      .catch(() => {})
  const ms = Date.now() - t0
  const s = await pvShown(page)
  if (kind === 'none') return { ok: !s, why: s ? `shown ${s.kind}` : '', c }
  if (!s) return { ok: false, why: 'nothing shown', c }
  const good =
    kind === 'card'
      ? s.kind === 'card' && s.text.startsWith(ENTRY[dest])
      : s.kind === 'crop' && s.ink > 0 && (kind === 'section' ? s.segs === 2 && s.fade : s.segs === 1 && !s.fade)
  // (at its own link: its near edge within a line of the link's box, under it or over it)
  const gap = s.rect.top >= c.bottom - 1 ? s.rect.top - c.bottom : c.top - s.rect.bottom
  const beside = gap >= -1 && gap <= 24
  return {
    ok: good && beside,
    why: good ? (beside ? '' : `${Math.round(gap)} px from its link`) : JSON.stringify(s),
    c,
    ms,
  }
}
/** a pane's centre */
const pvMid = (page, side) =>
  page.evaluate((s) => {
    const b = document.getElementById(s).getBoundingClientRect()
    return { x: b.x + b.width / 2, y: b.y + b.height / 2 }
  }, side)
/** a wheel over a side's pane by dy CSS px, then back by as much as it moved */
async function pvWheel(page, side, dy) {
  const m = await pvMid(page, side)
  const a = await pvScrollTop(page, side)
  await page.mouse.move(m.x, m.y)
  await page.mouse.wheel(0, dy)
  await page.waitForTimeout(900)
  const moved = (await pvScrollTop(page, side)) - a
  await page.mouse.wheel(0, -moved)
  await page.waitForTimeout(900)
  return moved
}
/** Chromium's count of the listeners on the window, the document and both panes' scrollers */
async function pvListeners(cdp) {
  const count = async (expr) => {
    const { result } = await cdp.send('Runtime.evaluate', { expression: expr })
    if (!result.objectId) return -1
    const { listeners } = await cdp.send('DOMDebugger.getEventListeners', { objectId: result.objectId })
    await cdp.send('Runtime.releaseObject', { objectId: result.objectId })
    return listeners.length
  }
  const scroller = (s) =>
    `(() => { let e = document.getElementById('${s}').querySelector('[data-page-number]'); while (e && !(e.scrollHeight > e.clientHeight + 4 && getComputedStyle(e).overflowY !== 'visible')) e = e.parentElement; return e })()`
  return [
    await count('window'),
    await count('document'),
    await count(scroller('left')),
    await count(scroller('right')),
  ].join('/')
}
const pvDo = (page, x) => page.evaluate((a) => window.__c.reader.do(a), x)
/** the first crop's row of a group shown and kept (a click on its preview): the kept panel and where it was clicked; 'n/a' where
 *  the group has no crop, the row failed where it did not show */
async function pvKeepRow(page, side, g, name) {
  const row = g.rows.find((r) => r[0] !== 'card' && r[0] !== 'none')
  if (!row) return 'n/a'
  const s = await pvShowAt(page, side, row)
  if (!s.ok) return { failed: new Map([[row, `${name}: not shown (${s.why})`]]) }
  const r = await page.evaluate(() => {
    const b = document.querySelector('.axt-pv:not([data-axt-out])').getBoundingClientRect()
    return { x: b.left + b.width / 2, y: b.top + b.height / 2 }
  })
  await page.mouse.click(r.x, r.y)
  await page.waitForTimeout(400)
  const k0 = await pvKept(page)
  if (!k0?.img) throw new Error(`${name}: no panel`)
  return { k0, r }
}
/** the kept panel closed by Esc, the pointer away */
async function pvCloseKept(page, name) {
  await page.mouse.move(2, 300)
  await page.keyboard.press('Escape')
  await page.waitForTimeout(600)
  if (await page.evaluate(() => !!document.querySelector('.axt-pv.axt-pv-kept'))) throw new Error(`${name}: not closed`)
}
/** [name, what it does to a pane holding page g.n of a side] */
const PV_DISTURB = [
  ['wheel-little', (page, side) => pvWheel(page, side, 150)],
  ['wheel-pages', (page, side, g) => pvWheel(page, side, g.n <= 3 ? 2600 : -2600)],
  [
    'zoom',
    async (page) => {
      await pvDo(page, { do: 'zoomBy', factor: 1.5 })
      await page.waitForTimeout(1500)
      await pvDo(page, { do: 'zoomBy', factor: 1 / 1.5 })
      await page.waitForTimeout(1500)
    },
  ],
  [
    'jump',
    async (page, side, g) => {
      // (each row's link pressed in turn, its return taken: a link with no target jumps as well)
      for (const row of g.rows) {
        const sel = pvOn(side, row[1], row[2])
        const c = await pvCentre(page, sel)
        if (!c) throw new Error(`jump: no link ${row[1]}`)
        await page.mouse.click(c.x, c.y)
        await page.waitForTimeout(900)
        const back = page.locator('button.back:not([data-out])').first()
        if (!(await back.count())) throw new Error(`jump: no way back after ${row[1]} (its jump not taken)`)
        await back.click()
        await page.waitForTimeout(1200)
      }
    },
  ],
  [
    'resize',
    async (page) => {
      await page.setViewportSize({ width: 1100, height: 760 })
      await page.waitForTimeout(1200)
      await page.setViewportSize({ width: 1400, height: 900 })
      await page.waitForTimeout(1200)
    },
  ],
  [
    'other-pane',
    async (page, side, g) => {
      await pvDo(page, { do: 'set', prefs: { sync: false } })
      await page.waitForTimeout(300)
      await pvWheel(page, side === 'left' ? 'right' : 'left', g.n <= 3 ? 2600 : -2600)
      await pvDo(page, { do: 'set', prefs: { sync: true } })
      await page.waitForTimeout(600)
    },
  ],
  [
    'kept',
    async (page, side, g) => {
      const row = g.rows.find((r) => r[0] !== 'card' && r[0] !== 'none')
      if (!row) return 'n/a'
      const s = await pvShowAt(page, side, row)
      if (!s.ok) return { failed: new Map([[row, `kept: not shown (${s.why})`]]) }
      const r = await page.evaluate(() => {
        const b = document.querySelector('.axt-pv:not([data-axt-out])').getBoundingClientRect()
        return { x: b.left + b.width / 2, y: b.top + b.height / 2 }
      })
      await page.mouse.click(r.x, r.y)
      await page.waitForTimeout(400)
      if (!(await page.evaluate(() => !!document.querySelector('.axt-pv.axt-pv-kept'))))
        throw new Error('kept: no panel')
      await page.mouse.move(2, 300)
      await page.keyboard.press('Escape')
      await page.waitForTimeout(600)
      if (await page.evaluate(() => !!document.querySelector('.axt-pv.axt-pv-kept')))
        throw new Error('kept: not closed')
    },
  ],
  [
    'kept-zoomed',
    async (page, side, g) => {
      // (a crop kept, then zoomed by a Ctrl-wheel past its opening size and settled, then closed)
      const row = g.rows.find((r) => r[0] !== 'card' && r[0] !== 'none')
      if (!row) return 'n/a'
      const s = await pvShowAt(page, side, row)
      if (!s.ok) return { failed: new Map([[row, `kept-zoomed: not shown (${s.why})`]]) }
      const r = await page.evaluate(() => {
        const b = document.querySelector('.axt-pv:not([data-axt-out])').getBoundingClientRect()
        return { x: b.left + b.width / 2, y: b.top + b.height / 2 }
      })
      await page.mouse.click(r.x, r.y)
      await page.waitForTimeout(400)
      const k0 = await pvKept(page)
      if (!k0?.img) throw new Error('kept-zoomed: no panel')
      await pvPinch(page, r.x, r.y, 6, -40, 600)
      const k1 = await pvKept(page)
      if (!(k1.img.w > k0.img.w || k1.pct === k0.pct)) throw new Error(`kept-zoomed: not zoomed ${k0.pct} -> ${k1.pct}`)
      // (drawn again at its new size's device pixels, whichever pane it is cut from)
      await pvSettled(page)
      const backing = await pvBacking(page)
      if (!pvBacked(backing))
        throw new Error(`kept-zoomed: drawn at fewer pixels than shown ${JSON.stringify(backing)}`)
      await page.mouse.move(2, 300)
      await page.keyboard.press('Escape')
      await page.waitForTimeout(600)
      if (await page.evaluate(() => !!document.querySelector('.axt-pv.axt-pv-kept')))
        throw new Error('kept-zoomed: not closed')
    },
  ],
  [
    'kept-shrunk',
    async (page, side, g) => {
      // (a crop kept, then zoomed under its default by a Ctrl-wheel and settled, drawn again at its smaller size's pixels and no
      // more, then closed: the approved ninth prototype's both ways)
      const kept = await pvKeepRow(page, side, g, 'kept-shrunk')
      if (!kept?.k0) return kept
      const { k0, r } = kept
      await pvPinch(page, r.x, r.y, 4, 40, 600)
      const k1 = await pvKept(page)
      if (!(k1.img.w < k0.img.w || k1.pct === k0.pct)) throw new Error(`kept-shrunk: not shrunk ${k0.pct} -> ${k1.pct}`)
      await pvSettled(page)
      const backing = await pvBacking(page)
      if (!pvBacked(backing))
        throw new Error(`kept-shrunk: drawn at other pixels than shown ${JSON.stringify(backing)}`)
      await pvCloseKept(page, 'kept-shrunk')
    },
  ],
  [
    'kept-rim',
    async (page, side, g) => {
      // (a crop kept, then resized by a drag on its bottom-right corner, 60 px out, released: drawn again at its new size; then
      // closed)
      const kept = await pvKeepRow(page, side, g, 'kept-rim')
      if (!kept?.k0) return kept
      const { k0 } = kept
      const p = pvRimPoint(k0.box, 'se')
      await pvDragFromTo(page, p, [p[0] + 60, p[1] + 60], 8)
      const k1 = await pvKept(page)
      if (!(k1.img.w > k0.img.w || pvBound(k1))) throw new Error(`kept-rim: not resized ${k0.pct} -> ${k1.pct}`)
      await pvSettled(page)
      const backing = await pvBacking(page)
      if (!pvBacked(backing)) throw new Error(`kept-rim: drawn at other pixels than shown ${JSON.stringify(backing)}`)
      await pvCloseKept(page, 'kept-rim')
    },
  ],
  [
    'hovers-20',
    async (page, side, g) => {
      // (twenty hovers over the page's links in turn: a row missed in any of them failed)
      const rows = g.rows.filter((r) => r[0] !== 'none')
      const failed = new Map()
      for (let i = 0; i < 20; i++) {
        const row = rows[i % rows.length]
        const s = await pvShowAt(page, side, row)
        if (!s.ok) failed.set(row, `hover ${i}: ${s.why}`)
      }
      return { failed }
    },
  ],
]
for (const side of ['left', 'right'])
  await check(
    `previews: show, disturb, show again on the ${side} pane: each kind (a card, a figure's, a table's, a display's, a section's window, a note's crop) with its target in view, near and far, shown, then shown again at its own link after each of: a wheel away and back (a little; several pages), a zoom and back, a jump and its return, a resize, the other pane scrolled alone, a kept panel opened and closed, a kept panel zoomed (drawn again at its new size's device pixels) and closed, one zoomed under its default and one resized by its rim (each drawn again at its size) and closed, twenty hovers; nothing left behind (surfaces, kept panels, listeners); a link with no target shows nothing and jumps (staging, 2026-11-28: a right crop gone for good after a scroll)`,
    async () => {
      const { page, context, errors } = await chromeLaid('s5-links', { ui: 'zh-CN' })
      const cdp = await context.newCDPSession(page)
      const head = JSON.parse(readFileSync(join(FIX, 's5-links', 'bundle', 'head.json'), 'utf8'))
      const pageOf = new Map(head.targets.map((t) => [JSON.parse(t[0]), t[2]]))
      pageOf.set('theorem.1', 2)
      const groups = [...new Set(PV_ROWS.map((r) => r[2]))].map((n) => ({ n, rows: PV_ROWS.filter((r) => r[2] === n) }))
      const table = {}
      const fails = []
      const mark = (row, col, ok, why) => {
        const k = `${row[0]} ${row[1]}@p${row[2]}`
        table[k] = table[k] ?? {}
        table[k][col] = ok ? 'ok' : 'FAIL'
        if (!ok) fails.push(`${k} ${col}: ${why}`)
      }
      try {
        let baseline = null
        for (const g of groups) {
          await pvToPage(page, side, g.n, pvOn(side, g.rows[0][1], g.n))
          for (const row of g.rows) {
            const place = await pvPlace(page, side, pageOf.get(row[1]))
            const s = await pvShowAt(page, side, row)
            mark(row, 'first', s.ok, s.why)
            Object.assign(table[`${row[0]} ${row[1]}@p${row[2]}`], { place, ms: s.ms })
          }
          if (!(await pvAway(page))) fails.push(`p${g.n} first: a preview left in the document`)
          baseline ??= await pvListeners(cdp)
          for (const [name, disturb] of PV_DISTURB) {
            let how
            try {
              how = await disturb(page, side, g)
            } catch (e) {
              for (const row of g.rows) mark(row, name, false, String(e?.message ?? e))
              await pvAway(page)
              await page.keyboard.press('Escape')
              continue
            }
            for (const row of g.rows) {
              if (how === 'n/a') {
                table[`${row[0]} ${row[1]}@p${row[2]}`][name] = 'n/a'
                continue
              }
              if (how?.failed?.has(row)) {
                mark(row, name, false, how.failed.get(row))
                continue
              }
              const s = await pvShowAt(page, side, row)
              mark(row, name, s.ok, s.why)
            }
            if (!(await pvAway(page))) fails.push(`p${g.n} ${name}: a preview left in the document`)
            if (await page.evaluate(() => !!document.querySelector('.axt-pv-kept')))
              fails.push(`p${g.n} ${name}: a kept panel left`)
            const now = await pvListeners(cdp)
            if (now !== baseline) fails.push(`p${g.n} ${name}: listeners ${baseline} -> ${now}`)
          }
        }
        const rows = Object.entries(table).map(
          ([k, v]) =>
            `${k} [${v.place}, ${v.ms ?? '-'} ms] ${['first', ...PV_DISTURB.map((d) => d[0])].map((c) => `${c}:${v[c] ?? '-'}`).join(' ')}`,
        )
        if (process.env.AXT_PV_TABLE)
          (await import('node:fs')).writeFileSync(`${process.env.AXT_PV_TABLE}-${side}.txt`, `${rows.join('\n')}\n`)
        assert(!fails.length, `${fails.length} failed: ${fails.slice(0, 12).join(' | ')}`)
        assert(!errors.length, errors.join('; '))
        return { rows: rows.length, disturbances: PV_DISTURB.length, listeners: baseline }
      } finally {
        await context.close()
      }
    },
  )

// ---------------------------------------------------------------- a phone: two fingers over the pages (§6.8), the page pill (§6.4)
/** a phone's window: 390 x 844 CSS px at 3 device pixels each, a touch screen and no hover (Chromium's and WebKit's mobile
 *  emulation; Firefox has none, its window the size alone) */
const PHONE = { viewport: { width: 390, height: 844 }, dpr: 3, touch: browserName !== 'firefox' }
/** a tablet's: wide enough for both panes side by side (under a finger the document area 720 px or more, §5) */
const TABLET = { viewport: { width: 1100, height: 800 }, dpr: 2, touch: true }
/**
 * Fingers on the screen as Chromium's own input sends them: CDP Input.dispatchTouchEvent, into the browser's input pipeline (its
 * touch-action, its gesture detector, its scroller and its page zoom), as a touch screen feeds it. `steps`: each step's points
 * (a finger by its place in the step); the first finger down, the second `gap` ms after it, each step after `ms` apart, then
 * every finger lifted. The suites' WebKit and Firefox take no fingers but one, by a tap (Playwright's touchscreen): these rows
 * run in Chromium
 */
async function fingers(page, cdp, steps, o = {}) {
  const pts = (s) => s.map(([x, y], i) => ({ x, y, id: i + 1 }))
  const send = (type, touchPoints) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints })
  await send('touchStart', pts(steps[0].slice(0, 1)))
  if (steps[0].length > 1) {
    await page.waitForTimeout(o.gap ?? 30)
    await send('touchStart', pts(steps[0]))
  }
  for (const s of steps.slice(1)) {
    await page.waitForTimeout(o.ms ?? 16)
    await send('touchMove', pts(s))
  }
  await page.waitForTimeout(o.ms ?? 16)
  // (`hold`: the fingers left down, for the check to read the page under them, then lifted by `lift`)
  if (o.hold) return () => send('touchEnd', [])
  await send('touchEnd', [])
}
/** a pinch's steps: two fingers about (x, y), `from` px apart across to `to`, in `n` moves, their midpoint carried by (dx, dy) */
const pinchSteps = (x, y, from, to, n, dx = 0, dy = 0) =>
  Array.from({ length: n + 1 }, (_, i) => {
    const h = (from + ((to - from) * i) / n) / 2,
      mx = x + (dx * i) / n,
      my = y + (dy * i) / n
    return [
      [mx - h, my],
      [mx + h, my],
    ]
  })
/** what the page does while fingers are on it, read in the page: the visual viewport's scale at every frame, the canvases added
 *  to either pane and each pane's --scale-factor written (with the time of each), the touch events (whether each was
 *  dispatched cancelable, i.e. blocking) and the times of the first move and the last finger lifted */
const touchWatch = (page) =>
  page.evaluate(() => {
    const w = { vv: [], canvases: [], scales: [], events: [], firstMove: null, lifted: null, frames: [] }
    const now = () => Math.round(performance.now() * 10) / 10
    const factor = (style) => /--scale-factor:\s*([\d.]+)/.exec(style ?? '')?.[1] ?? null
    const mo = new MutationObserver((list) => {
      for (const [i, m] of list.entries())
        if (m.type === 'childList') {
          for (const n of m.addedNodes)
            if (n.nodeName === 'CANVAS' || n.querySelector?.('canvas')) w.canvases.push(now())
        } else if (
          m.target.classList.contains('pdfViewer') &&
          /^(left|right)$/.test(m.target.parentElement?.id ?? '')
        ) {
          // (the pane's own pages' scale: its viewer's, which PDF.js and the stack write once a zoom is applied; each write's
          // own value, the next write's old one or, for its last, the element's now: a task that writes the element's style
          // several times changes its scale once)
          const after = list.slice(i + 1).find((x) => x.target === m.target && x.type === 'attributes')
          const v = factor(after ? after.oldValue : m.target.getAttribute('style'))
          if (v !== null && v !== factor(m.oldValue))
            w.scales.push({ side: m.target.parentElement.id, v: Number(v), at: now() })
        }
    })
    for (const id of ['left', 'right'])
      mo.observe(document.getElementById(id), {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['style'],
        attributeOldValue: true,
      })
    for (const type of ['touchstart', 'touchmove', 'touchend', 'touchcancel'])
      addEventListener(
        type,
        (e) => {
          w.events.push({ type, n: e.touches.length, cancelable: e.cancelable })
          if (type === 'touchmove') w.firstMove ??= now()
          // (the gesture's end: the first lift that leaves fewer than two fingers, which commits a pinch; Chromium sends a lift
          // of two fingers as one touchend a finger)
          if (type === 'touchend' && e.touches.length < 2) w.lifted ??= now()
        },
        { capture: true, passive: true },
      )
    const frame = (t) => {
      w.vv.push(visualViewport.scale)
      w.frames.push(Math.round(t * 10) / 10)
      requestAnimationFrame(frame)
    }
    requestAnimationFrame(frame)
    window.__touch = w
    return true
  })
/** the page of a pane under a point of the screen and the point as a share of its box (null: none there) */
const pagePointAt = (page, x, y) =>
  page.evaluate(
    ([x, y]) => {
      const el = document
        .elementsFromPoint(x, y)
        .find((e) => e.matches('#left .page[data-page-number], #right .page[data-page-number]'))
      if (!el) return null
      const r = el.getBoundingClientRect()
      return {
        side: el.closest('#left') ? 'left' : 'right',
        n: Number(el.dataset.pageNumber),
        fx: (x - r.left) / r.width,
        fy: (y - r.top) / r.height,
      }
    },
    [x, y],
  )
/** where a page's point (as `pagePointAt` gave it) is on the screen now */
const screenOfPagePoint = (page, p) =>
  page.evaluate((p) => {
    const el = document.querySelector(`#${p.side} .page[data-page-number="${p.n}"]`)
    if (!el) return null
    const r = el.getBoundingClientRect()
    return { x: r.left + p.fx * r.width, y: r.top + p.fy * r.height }
  }, p)
/** the chrome laid over `name` in a window `o`, the right pane taken to page `n`'s middle, and its CDP session */
async function touchLaid(name, o, n = 3) {
  const opened = await chromeLaid(name, {}, o)
  const { page, context } = opened
  await page.evaluate((n) => window.__c.reader.do({ do: 'page', side: 'right', page: n }), n)
  await page.waitForTimeout(800)
  const cdp = await context.newCDPSession(page)
  return { ...opened, cdp }
}
const scaleOf = (page) => page.evaluate(() => window.__c.reader.state().view.scale)

if (browserName === 'chromium') {
  await check(
    "touch: a pinch out over a page zooms the reader by the fingers' ratio, about the point between them carried with them; the browser's page never zooms; drawn again once, nothing drawn while the fingers move (Chromium's own touches)",
    async () => {
      const { page, context, errors, cdp } = await touchLaid('s5-links', PHONE)
      try {
        const box = await page.evaluate(() => {
          const r = document.getElementById('right').getBoundingClientRect()
          return { left: r.left, top: r.top, width: r.width, height: r.height }
        })
        const m0 = [box.left + box.width / 2, box.top + box.height * 0.45]
        const drift = 40
        const under = await pagePointAt(page, ...m0)
        assert(under, `no page under the fingers at ${m0}`)
        const s0 = await scaleOf(page)
        await touchWatch(page)
        // (80 px apart to 200: a ratio of 2.5, the midpoint carried 40 px down)
        const lift = await fingers(page, cdp, pinchSteps(m0[0], m0[1], 80, 200, 12, 0, drift), { hold: true })
        // (the point as the preview shows it, the fingers still down)
        const shown = await screenOfPagePoint(page, under)
        await lift()
        await page.waitForTimeout(900)
        const w = await page.evaluate(() => window.__touch)
        const s1 = await scaleOf(page)
        const m1 = [m0[0], m0[1] + drift]
        const now = await screenOfPagePoint(page, under)
        const off = now ? Math.hypot(now.x - m1[0], now.y - m1[1]) : null
        const during = w.canvases.filter((t) => t >= w.firstMove && t <= w.lifted).length
        const scalesDuring = w.scales.filter((s) => s.at <= w.lifted).length
        const after = w.scales.filter((s) => s.at > w.lifted)
        const per = {
          left: after.filter((s) => s.side === 'left').length,
          right: after.filter((s) => s.side === 'right').length,
        }
        const out = {
          s0,
          s1,
          want: +(s0 * 2.5).toFixed(3),
          m1,
          shown: shown && { x: +shown.x.toFixed(2), y: +shown.y.toFixed(2) },
          now: now && { x: +now.x.toFixed(2), y: +now.y.toFixed(2) },
          vvMax: Math.max(...w.vv),
          vvMin: Math.min(...w.vv),
          off: off === null ? null : +off.toFixed(2),
          canvasesWhileMoving: during,
          canvasesAfter: w.canvases.filter((t) => t > w.lifted).length,
          scaleWritesWhileMoving: scalesDuring,
          scaleWritesAfter: per,
        }
        assert(Math.abs(s1 - Math.round(s0 * 2.5 * 100) / 100) <= 0.011, `the scale ${JSON.stringify(out)}`)
        assert(out.vvMax === 1 && out.vvMin === 1, `the browser's page zoomed ${JSON.stringify(out)}`)
        assert(off !== null && off <= 2, `the point between the fingers left them ${JSON.stringify(out)}`)
        assert(during === 0 && scalesDuring === 0, `drawn while the fingers moved ${JSON.stringify(out)}`)
        assert(per.left === 1 && per.right === 1 && out.canvasesAfter > 0, `not committed once ${JSON.stringify(out)}`)
        assert(!errors.length, errors.join('; '))
        return out
      } finally {
        await context.close()
      }
    },
  )

  await check(
    "touch: a pinch in to the reader's least scale stops there, and the browser's page is never shrunk (Chromium's own touches)",
    async () => {
      const { page, context, errors, cdp } = await touchLaid('s5-links', PHONE)
      try {
        const s0 = await scaleOf(page)
        await touchWatch(page)
        for (let i = 0; i < 2; i++) {
          await fingers(page, cdp, pinchSteps(195, 450, 300, 20, 16))
          await page.waitForTimeout(500)
        }
        await page.waitForTimeout(400)
        const w = await page.evaluate(() => window.__touch)
        const out = {
          s0,
          s1: await scaleOf(page),
          vvMax: Math.max(...w.vv),
          vvMin: Math.min(...w.vv),
          width: await page.evaluate(() => document.documentElement.clientWidth),
        }
        assert(out.s1 === 0.1, `not at the least ${JSON.stringify(out)}`)
        assert(out.vvMax === 1 && out.vvMin === 1 && out.width === 390, `the page shrunk ${JSON.stringify(out)}`)
        assert(!errors.length, errors.join('; '))
        return out
      } finally {
        await context.close()
      }
    },
  )

  await check(
    "touch: a pinch over the page pill or the scroll indicator's shown thumb zooms nothing: the pane's own interface (Chromium's own touches)",
    async () => {
      const out = {}
      for (const what of ['pill', 'indicator']) {
        const { page, context, errors, cdp } = await touchLaid('s5-links', PHONE)
        try {
          // (shown, as a scroll of the reader's own shows them: a touch, then the pane scrolled; under a finger the indicator is
          // the pane's interface where it takes one, its thumb while it is shown, §6.5: hidden, its strip is the pages')
          await page.touchscreen.tap(4, 500)
          await page.evaluate(() => {
            document.getElementById('right').scrollTop += 30
          })
          await page.waitForTimeout(150)
          const s0 = await scaleOf(page)
          const b = await page.evaluate((what) => {
            const el = document.querySelector(
              `.pane[data-side="right"] .${what === 'indicator' ? 'indicator i' : what}`,
            )
            const r = el.getBoundingClientRect()
            return { x: r.left, y: r.top, w: r.width, h: r.height }
          }, what)
          // (both fingers come down on it; the pill's across its width, the indicator's along its length)
          const steps =
            what === 'pill'
              ? pinchSteps(b.x + b.w / 2, b.y + b.h / 2, b.w * 0.5, b.w * 1.6, 10)
              : Array.from({ length: 11 }, (_, i) => [
                  [b.x + b.w / 2, b.y + b.h / 2 - 40 - 6 * i],
                  [b.x + b.w / 2, b.y + b.h / 2 + 40 + 6 * i],
                ])
          await touchWatch(page)
          await fingers(page, cdp, steps)
          await page.waitForTimeout(600)
          const w = await page.evaluate(() => window.__touch)
          out[what] = { s0, s1: await scaleOf(page), vvMax: Math.max(...w.vv), scaleWrites: w.scales.length }
          assert(!errors.length, errors.join('; '))
        } finally {
          await context.close()
        }
      }
      const wrong = Object.entries(out).filter(([, r]) => r.s1 !== r.s0 || r.scaleWrites || r.vvMax !== 1)
      assert(!wrong.length, `zoomed ${JSON.stringify(out)}`)
      return out
    },
  )

  await check(
    "touch: two fingers moving together carry the pages and change no scale: the fit chosen stays chosen (Chromium's own touches)",
    async () => {
      const { page, context, errors, cdp } = await touchLaid('s5-links', PHONE)
      try {
        const m0 = [195, 450]
        const under = await pagePointAt(page, ...m0)
        const before = await page.evaluate(() => ({
          scale: window.__c.reader.state().view.scale,
          zoom: window.__c.reader.state().view.zoom,
        }))
        await touchWatch(page)
        // (60 px apart, both moved 80 px up together)
        await fingers(
          page,
          cdp,
          Array.from({ length: 9 }, (_, i) => [
            [m0[0] - 30, m0[1] - 10 * i],
            [m0[0] + 30, m0[1] - 10 * i],
          ]),
        )
        await page.waitForTimeout(700)
        const w = await page.evaluate(() => window.__touch)
        const after = await page.evaluate(() => ({
          scale: window.__c.reader.state().view.scale,
          zoom: window.__c.reader.state().view.zoom,
        }))
        const now = await screenOfPagePoint(page, under)
        const out = {
          before,
          after,
          off: now ? +Math.hypot(now.x - m0[0], now.y - (m0[1] - 80)).toFixed(2) : null,
          scaleWrites: w.scales.length,
          vvMax: Math.max(...w.vv),
        }
        assert(
          after.scale === before.scale && after.zoom === before.zoom && !out.scaleWrites,
          `the scale or the fit changed ${JSON.stringify(out)}`,
        )
        assert(out.off !== null && out.off <= 2 && out.vvMax === 1, `the pages not carried ${JSON.stringify(out)}`)
        assert(!errors.length, errors.join('; '))
        return out
      } finally {
        await context.close()
      }
    },
  )

  await check(
    "touch: a second finger joining a finger's scroll makes a pinch drawn once, after it, as any (Chromium's own touches)",
    async () => {
      const { page, context, errors, cdp } = await touchLaid('s5-links', PHONE)
      try {
        const send = (type, touchPoints) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints })
        const s0 = await scaleOf(page)
        await touchWatch(page)
        // (one finger drags 100 px up; a second comes down 80 px to its right; the first goes on up and out, the second
        // stays: a pinch begun inside a scroll)
        await send('touchStart', [{ x: 160, y: 600, id: 1 }])
        for (let i = 1; i <= 5; i++) {
          await page.waitForTimeout(16)
          await send('touchMove', [{ x: 160, y: 600 - 20 * i, id: 1 }])
        }
        await page.waitForTimeout(16)
        await send('touchStart', [
          { x: 160, y: 500, id: 1 },
          { x: 240, y: 500, id: 2 },
        ])
        for (let i = 1; i <= 12; i++) {
          await page.waitForTimeout(16)
          await send('touchMove', [
            { x: 160 - 6 * i, y: 500 - 8 * i, id: 1 },
            { x: 240, y: 500, id: 2 },
          ])
        }
        await page.waitForTimeout(16)
        const atLift = await page.evaluate(() => ({ ...window.__touch, now: performance.now() }))
        await send('touchEnd', [])
        await page.waitForTimeout(900)
        const w = await page.evaluate(() => window.__touch)
        const out = {
          s0,
          s1: await scaleOf(page),
          scaleWritesWhileDown: w.scales.filter((s) => s.at <= atLift.now).length,
          canvasesWhileDown: w.canvases.filter((t) => t <= atLift.now).length,
          scaleWritesAfter: w.scales.filter((s) => s.at > atLift.now).length,
          vvMax: Math.max(...w.vv),
        }
        assert(out.s1 > s0 && out.vvMax === 1, `no zoom ${JSON.stringify(out)}`)
        assert(
          !out.scaleWritesWhileDown && !out.canvasesWhileDown,
          `drawn while the fingers were down ${JSON.stringify(out)}`,
        )
        assert(!errors.length, errors.join('; '))
        return out
      } finally {
        await context.close()
      }
    },
  )

  await check(
    "touch: a pinch's planted finger lifted first is no tap: the other pane is not levelled to it (sync off, two panes; Chromium's own touches)",
    async () => {
      const { page, context, errors, cdp } = await touchLaid('s5-links', TABLET)
      try {
        const send = (type, touchPoints) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints })
        await page.evaluate(() => window.__c.reader.do({ do: 'set', prefs: { sync: false } }))
        await page.waitForTimeout(300)
        await page.evaluate(() => window.__c.reader.do({ do: 'page', side: 'left', page: 5 }))
        await page.evaluate(() => window.__c.reader.do({ do: 'page', side: 'right', page: 2 }))
        await page.waitForTimeout(800)
        const r = await page.evaluate(() => {
          const b = document.getElementById('right').getBoundingClientRect()
          const l = document.getElementById('left').getBoundingClientRect()
          return {
            x: b.left + b.width / 2,
            y: b.top + b.height / 2,
            lx: l.left + l.width / 2,
            ly: l.top + l.height / 2,
          }
        })
        const leftBefore = await pagePointAt(page, r.lx, r.ly)
        // (the second finger planted; the first spreads away from it; the planted one lifted first, at once)
        await send('touchStart', [{ x: r.x - 40, y: r.y, id: 1 }])
        await page.waitForTimeout(30)
        await send('touchStart', [
          { x: r.x - 40, y: r.y, id: 1 },
          { x: r.x + 40, y: r.y, id: 2 },
        ])
        for (let i = 1; i <= 8; i++) {
          await page.waitForTimeout(16)
          await send('touchMove', [
            { x: r.x - 40 - 8 * i, y: r.y, id: 1 },
            { x: r.x + 40, y: r.y, id: 2 },
          ])
        }
        await send('touchEnd', [{ x: r.x + 40, y: r.y, id: 2 }])
        await page.waitForTimeout(50)
        await send('touchEnd', [])
        await page.waitForTimeout(900)
        const leftAfter = await pagePointAt(page, r.lx, r.ly)
        const out = { leftBefore, leftAfter }
        assert(leftBefore && leftAfter && leftAfter.n === leftBefore.n, `the left pane levelled ${JSON.stringify(out)}`)
        assert(!errors.length, errors.join('; '))
        return out
      } finally {
        await context.close()
      }
    },
  )

  await check(
    "touch: a pinch over the toolbar zooms nothing, neither the reader nor the browser's page (Chromium's own touches)",
    async () => {
      const { page, context, errors, cdp } = await touchLaid('s5-links', PHONE)
      try {
        const s0 = await scaleOf(page)
        const y = await page.evaluate(() => {
          const r = document.querySelector('header.bar').getBoundingClientRect()
          return r.top + r.height / 2
        })
        await touchWatch(page)
        await fingers(page, cdp, pinchSteps(195, y, 60, 220, 12))
        await page.waitForTimeout(600)
        const w = await page.evaluate(() => window.__touch)
        const out = { s0, s1: await scaleOf(page), vvMax: Math.max(...w.vv), scaleWrites: w.scales.length }
        assert(out.s1 === s0 && out.scaleWrites === 0, `the reader zoomed ${JSON.stringify(out)}`)
        assert(out.vvMax === 1, `the browser's page zoomed ${JSON.stringify(out)}`)
        assert(!errors.length, errors.join('; '))
        return out
      } finally {
        await context.close()
      }
    },
  )

  await check(
    "touch: one finger scrolls the pages as the browser scrolls them, its momentum kept; its touchmoves dispatched non-blocking, and no touch listener of the page's may block one (Chromium's own touches)",
    async () => {
      const { page, context, errors, cdp } = await touchLaid('s5-links', PHONE, 2)
      try {
        const top0 = await page.evaluate(() => document.getElementById('right').scrollTop)
        await touchWatch(page)
        await page.evaluate(() =>
          addEventListener(
            'touchend',
            () => {
              window.__touch.atLift = document.getElementById('right').scrollTop
            },
            { capture: true, passive: true },
          ),
        )
        await fingers(
          page,
          cdp,
          Array.from({ length: 9 }, (_, i) => [[195, 700 - 40 * i]]),
        )
        await page.waitForTimeout(900)
        const w = await page.evaluate(() => window.__touch)
        const top1 = await page.evaluate(() => document.getElementById('right').scrollTop)
        // (the touch listeners on the window, the document, the reader's root, the document area and the pane's scroller,
        // each with how it is registered)
        const listeners = {}
        const scripts = new Map()
        cdp.on('Debugger.scriptParsed', (e) => scripts.set(e.scriptId, e.url))
        await cdp.send('Debugger.enable')
        for (const [name, expr] of [
          ['window', 'window'],
          ['document', 'document'],
          ['body', 'document.body'],
          ['doc', "document.querySelector('main.doc')"],
          ['pane', "document.querySelector('.pane[data-side=right]')"],
          ['scroller', "document.getElementById('right')"],
        ]) {
          const { result } = await cdp.send('Runtime.evaluate', { expression: expr })
          const { listeners: l } = await cdp.send('DOMDebugger.getEventListeners', { objectId: result.objectId })
          await cdp.send('Runtime.releaseObject', { objectId: result.objectId })
          // (a listener of a script our server served is the page's; one of a script of no address is the suite's own: Playwright's
          // hit-target check, blocking, on the window for touchstart, touchend and touchcancel, in every page it drives)
          listeners[name] = l
            .filter((x) => x.type.startsWith('touch'))
            .map(
              (x) =>
                `${x.type}${x.passive ? '' : ':blocking'}${(scripts.get(x.scriptId) ?? '').startsWith(server.origin) ? '' : ':suite'}`,
            )
        }
        const blocking = Object.values(listeners)
          .flat()
          .filter((x) => x.includes(':blocking') && !x.endsWith(':suite'))
        const moves = w.events.filter((e) => e.type === 'touchmove')
        const out = {
          moved: Math.round(w.atLift - top0),
          momentum: Math.round(top1 - w.atLift),
          moves: moves.length,
          // (the touchstart and the first touchmove are dispatched blocking for the suite's own blocking touchstart on the window,
          // Playwright's: Chromium sends a sequence's first move as its start was; every move after it is the scroll's)
          firstBlocking: moves[0]?.cancelable ?? null,
          laterBlocking: moves.slice(1).filter((e) => e.cancelable).length,
          listeners,
        }
        assert(out.moved > 200 && out.momentum > 10, `not the browser's scroll ${JSON.stringify(out)}`)
        assert(out.laterBlocking === 0, `touchmoves dispatched blocking ${JSON.stringify(out)}`)
        assert(!blocking.length, `blocking touch listeners ${blocking}`)
        assert(!errors.length, errors.join('; '))
        return out
      } finally {
        await context.close()
      }
    },
  )

  await check(
    "touch: a pinch in the two-pane display zooms both panes together, each drawn again once (Chromium's own touches)",
    async () => {
      const { page, context, errors, cdp } = await touchLaid('s5-links', TABLET)
      try {
        const shown = await page.evaluate(() =>
          ['left', 'right'].map((s) => document.getElementById(s).getBoundingClientRect().width),
        )
        assert(
          shown.every((x) => x > 300),
          `not two panes ${shown}`,
        )
        const s0 = await scaleOf(page)
        const r = await page.evaluate(() => {
          const b = document.getElementById('right').getBoundingClientRect()
          return { x: b.left + b.width / 2, y: b.top + b.height / 2 }
        })
        await touchWatch(page)
        await fingers(page, cdp, pinchSteps(r.x, r.y, 100, 180, 10))
        await page.waitForTimeout(900)
        const w = await page.evaluate(() => window.__touch)
        const factor = await page.evaluate(() =>
          ['left', 'right'].map((s) =>
            Number(document.querySelector(`#${s} > .pdfViewer`).style.getPropertyValue('--scale-factor')),
          ),
        )
        const s1 = await scaleOf(page)
        const after = w.scales.filter((s) => s.at > w.lifted)
        const out = {
          s0,
          s1,
          factor,
          writes: {
            left: after.filter((s) => s.side === 'left').length,
            right: after.filter((s) => s.side === 'right').length,
          },
          vvMax: Math.max(...w.vv),
        }
        assert(Math.abs(s1 - Math.round(s0 * 1.8 * 100) / 100) <= 0.011, `the scale ${JSON.stringify(out)}`)
        assert(
          factor.every((f) => Math.abs(f - s1 * (96 / 72)) < 1e-6),
          `the panes' scales ${JSON.stringify(out)}`,
        )
        assert(
          out.writes.left === 1 && out.writes.right === 1 && out.vvMax === 1,
          `not once, together ${JSON.stringify(out)}`,
        )
        assert(!errors.length, errors.join('; '))
        return out
      } finally {
        await context.close()
      }
    },
  )

  // (a reading, not a gate: the frames a pinch's fingers take at 1x and 4x CPU, the transform's path; nothing drawn meanwhile)
  for (const rate of [1, 4])
    await check(
      `touch: the frames of a pinch out, the fingers 16 ms apart, at ${rate}x CPU (s5-links laid; a reading)`,
      async () => {
        const { page, context, errors, cdp } = await touchLaid('s5-links', PHONE)
        try {
          await cdp.send('Emulation.setCPUThrottlingRate', { rate })
          await touchWatch(page)
          await fingers(page, cdp, pinchSteps(195, 450, 80, 240, 30, 0, 20))
          await page.waitForTimeout(1200)
          await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 })
          const w = await page.evaluate(() => window.__touch)
          const frames = w.frames.filter((t) => t >= w.firstMove && t <= w.lifted)
          const gaps = frames.slice(1).map((t, i) => t - (frames[i] ?? t))
          const out = {
            ms: Math.round(w.lifted - w.firstMove),
            frames: frames.length,
            dropped: gaps.reduce((a, g) => a + Math.max(0, Math.round(g / (1000 / 60)) - 1), 0),
            longest: Math.round(Math.max(0, ...gaps)),
            canvasesWhileMoving: w.canvases.filter((t) => t >= w.firstMove && t <= w.lifted).length,
            canvasesAfter: w.canvases.filter((t) => t > w.lifted).length,
          }
          assert(out.canvasesWhileMoving === 0, `drawn while the fingers moved ${JSON.stringify(out)}`)
          assert(!errors.length, errors.join('; '))
          return out
        } finally {
          await context.close()
        }
      },
    )
}

// ---------------------------------------------------------------- the pinch is one transform on one layer (§6.8): read by structure
// From the second finger down until the fingers lift (a wheel's pinch: from its first step until its timer), the gesture is the
// reader's alone and moves one thing: the pane's scroll never changes, style is written on one element a pane, its transform
// changes in every frame an input moved it, nothing is drawn or committed; then one commit, the point held standing where the
// preview showed it, no frame showing the pane's ground or an empty page where pages were. Over a laid paper of twenty-four
// pages (s7-long), far from its ends. Never a frame count or a time: the structure alone
/** what the page does from now on, read in the page: each frame (its time, each pane's scroll, a point of a page followed on
 *  the screen, the probes that show no drawn page), every style written in either pane with its element and its transform,
 *  the canvases added, each pane's --scale-factor written, the scroll events, the inputs (touchmoves, wheels) and the second
 *  finger's coming down and the lift */
const pinchWatch = (page) =>
  page.evaluate(() => {
    const w = {
      frames: [],
      inputs: [],
      writes: [],
      canvases: [],
      scales: [],
      scrolls: [],
      second: null,
      lifted: null,
      follow: null,
      probes: null,
    }
    const now = () => performance.now()
    const ids = new WeakMap()
    let next = 0
    const idOf = (el) => {
      if (!ids.has(el)) ids.set(el, ++next)
      return ids.get(el)
    }
    const factor = (style) => /--scale-factor:\s*([\d.]+)/.exec(style ?? '')?.[1] ?? null
    const mo = new MutationObserver((list) => {
      const t = now()
      for (const m of list) {
        if (m.type === 'childList') {
          for (const n of m.addedNodes) if (n.nodeName === 'CANVAS' || n.querySelector?.('canvas')) w.canvases.push(t)
          continue
        }
        const el = m.target
        const side = el.closest('.pane')?.dataset.side ?? null
        w.writes.push({ t, side, id: idOf(el), transform: el.style?.transform ?? '' })
        // (the pane's own pages' scale: its stack's, which PDF.js and the stack write once a zoom is applied)
        if (el.classList?.contains('pdfViewer') && /^(left|right)$/.test(el.parentElement?.id ?? '')) {
          const after = list.slice(list.indexOf(m) + 1).find((x) => x.target === el && x.type === 'attributes')
          const v = factor(after ? after.oldValue : el.getAttribute('style'))
          if (v !== null && v !== factor(m.oldValue)) w.scales.push({ side, t, v: Number(v) })
        }
      }
    })
    for (const p of document.querySelectorAll('.pane'))
      mo.observe(p, {
        childList: true,
        subtree: true,
        attributes: true,
        attributeFilter: ['style'],
        attributeOldValue: true,
      })
    for (const side of ['left', 'right'])
      document
        .getElementById(side)
        .addEventListener('scroll', () => w.scrolls.push({ t: now(), side }), { passive: true })
    const opts = { capture: true, passive: true }
    addEventListener(
      'touchstart',
      (e) => {
        if (e.touches.length === 2) w.second ??= now()
      },
      opts,
    )
    addEventListener('touchmove', () => w.inputs.push(now()), opts)
    addEventListener(
      'wheel',
      (e) => {
        if (e.ctrlKey) {
          w.second ??= now()
          w.inputs.push(now())
        }
      },
      opts,
    )
    addEventListener(
      'touchend',
      (e) => {
        if (e.touches.length < 2 && w.second !== null) w.lifted ??= now()
      },
      opts,
    )
    const pageUnder = (x, y) =>
      document
        .elementsFromPoint(x, y)
        .find((e) => e.matches('#left .page[data-page-number], #right .page[data-page-number]'))
    // (a page drawn: not its skeleton, and a drawing in it, the original's canvas or a laid page's own text and crops)
    const drawn = (pg) =>
      !!pg &&
      !pg.querySelector('.axt-sk') &&
      ([...pg.querySelectorAll('canvas')].some((c) => c.width > 0) || pg.textContent.trim() !== '')
    window.__pwPages = { pageUnder, drawn }
    const frame = () => {
      const f = { t: now(), scroll: {} }
      for (const side of ['left', 'right']) {
        const c = document.getElementById(side)
        f.scroll[side] = [c.scrollLeft, c.scrollTop]
      }
      if (w.follow) {
        const el = document.querySelector(`#${w.follow.side} .page[data-page-number="${w.follow.n}"]`)
        const r = el?.getBoundingClientRect()
        f.at = r ? [r.left + w.follow.fx * r.width, r.top + w.follow.fy * r.height] : null
        // (the anchor's page and its neighbours' boxes as shown)
        f.boxes = {}
        for (const n of [w.follow.n - 1, w.follow.n, w.follow.n + 1]) {
          const b = document.querySelector(`#${w.follow.side} .page[data-page-number="${n}"]`)?.getBoundingClientRect()
          if (b) f.boxes[n] = [b.left, b.top, b.width, b.height]
        }
      }
      if (w.probes) f.blank = w.probes.filter(([x, y]) => !drawn(pageUnder(x, y))).length
      w.frames.push(f)
      requestAnimationFrame(frame)
    }
    requestAnimationFrame(frame)
    window.__pw = w
    return true
  })
/** the panes quiet: nothing written or added in them for `ms` (the pages the view asked drawn, drawn), at most `most` ms */
const pinchQuiet = (page, ms = 600, most = 10_000) =>
  page.evaluate(
    ([ms, most]) =>
      new Promise((done) => {
        let last = performance.now()
        const mo = new MutationObserver(() => {
          last = performance.now()
        })
        for (const p of document.querySelectorAll('.pane'))
          mo.observe(p, { childList: true, subtree: true, attributes: true })
        const t0 = performance.now()
        const look = () => {
          const t = performance.now()
          if (t - last >= ms || t - t0 >= most) {
            mo.disconnect()
            done(Math.round(t - t0))
          } else setTimeout(look, 50)
        }
        setTimeout(look, 50)
      }),
    [ms, most],
  )
/** from now on, the page's point under (x, y) followed on the screen at each frame */
const pinchFollow = (page, side, x, y) =>
  page.evaluate(
    ([side, x, y]) => {
      const el = window.__pwPages.pageUnder(x, y)
      if (!el) return null
      const r = el.getBoundingClientRect()
      window.__pw.follow = {
        side,
        n: Number(el.dataset.pageNumber),
        fx: (x - r.left) / r.width,
        fy: (y - r.top) / r.height,
      }
      return window.__pw.follow
    },
    [side, x, y],
  )
/** the points of a 3 x 3 grid over each pane shown that stand on a drawn page as the pane shows it now (the preview's last
 *  picture): each read again at every frame from now on, standing on a drawn page or not */
const pinchProbes = (page) =>
  page.evaluate(() => {
    const { pageUnder, drawn } = window.__pwPages
    const probes = []
    for (const side of ['left', 'right']) {
      const b = document.getElementById(side).getBoundingClientRect()
      if (!b.width) continue
      for (const i of [0.15, 0.5, 0.85])
        for (const j of [0.15, 0.5, 0.85]) probes.push([b.left + i * b.width, b.top + j * b.height])
    }
    window.__pw.probes = probes.filter(([x, y]) => drawn(pageUnder(x, y)))
    return window.__pw.probes.length
  })
const scaleIn = (transform) => {
  const m = /scale\(([\d.e+-]+)/.exec(transform ?? '')
  return m ? Number(m[1]) : 1
}
/**
 * The watch's reading of a gesture, by structure: during it (from the second finger, or the first zoom wheel, to the lift, or the
 * commit's first scale written) each pane's scroll in every frame against its first, the scroll events, the elements written in
 * each pane, the frames an input came in and whether the next one's write moved the transform and its scale, the canvases added
 * and the scales written; after it, the scales written per pane, the followed point's largest step from the frame after the last
 * input on (the preview's last picture) and the probes on no drawn page in any frame from then on
 */
function pinchRead(w, { end, shown, spread = true }) {
  const during = (t) => t >= w.second && t < end
  const framesDuring = w.frames.filter((f) => during(f.t))
  const scrolled = {}
  for (const side of shown) {
    const first = framesDuring[0]?.scroll[side]
    scrolled[side] = framesDuring.filter((f) => f.scroll[side][0] !== first[0] || f.scroll[side][1] !== first[1]).length
  }
  const written = {}
  for (const side of ['left', 'right'])
    written[side] = new Set(w.writes.filter((x) => x.side === side && during(x.t)).map((x) => x.id)).size
  // (each frame an input came in: a write of its frame moved an element's transform from what that element held, and its scale
  // where the fingers spread)
  const frames = w.frames.map((f) => f.t)
  const held = new Map()
  let still = 0,
    unscaled = 0,
    inputFrames = 0,
    seen = 0
  for (let i = 1; i + 1 < frames.length; i++) {
    if (!(frames[i] < end)) break
    for (; seen < w.writes.length && w.writes[seen].t < frames[i]; seen++)
      if (w.writes[seen].side === shown[0]) held.set(w.writes[seen].id, w.writes[seen].transform)
    if (!w.inputs.some((t) => t > frames[i - 1] && t <= frames[i])) continue
    inputFrames++
    const mine = w.writes.filter((x) => x.side === shown[0] && x.t >= frames[i] && x.t < frames[i + 1])
    const moved = mine.filter((x) => x.transform !== (held.get(x.id) ?? ''))
    if (!moved.length) still++
    else if (spread && !moved.some((x) => scaleIn(x.transform) !== scaleIn(held.get(x.id)))) unscaled++
  }
  const lastInput = w.inputs.filter((t) => t < end).at(-1) ?? w.second
  const after = w.frames.filter((f) => f.t > lastInput)
  // (the preview's last picture: the frame after the one the last input came in)
  const settled = after.slice(1)
  const base = settled[0]?.at
  const steps = settled.filter((f) => f.at && base).map((f) => Math.hypot(f.at[0] - base[0], f.at[1] - base[1]))
  const scalesAfter = {}
  for (const side of shown) scalesAfter[side] = w.scales.filter((s) => s.side === side && s.t >= end).length
  // (the anchor's page and its neighbours: their boxes in the preview's last picture, and after the commit)
  const lastShown = settled[0]?.boxes ?? {}
  const committed = w.frames.at(-1)?.boxes ?? {}
  const shift = Object.fromEntries(
    Object.keys(lastShown)
      .filter((n) => committed[n])
      .map((n) => [
        n,
        [+(committed[n][0] - lastShown[n][0]).toFixed(2), +(committed[n][1] - lastShown[n][1]).toFixed(2)],
      ]),
  )
  return {
    scrolled,
    scrollEvents: w.scrolls.filter((s) => during(s.t) && shown.includes(s.side)).length,
    written,
    inputFrames,
    still,
    unscaled,
    canvasesDuring: w.canvases.filter(during).length,
    scalesDuring: w.scales.filter((s) => during(s.t)).length,
    scalesAfter,
    held: steps.length ? +Math.max(...steps).toFixed(2) : null,
    blank: Math.max(0, ...settled.map((f) => f.blank ?? 0)),
    shift,
    scaleTimes: w.scales.map((x) => [x.side[0], +(x.t - end).toFixed(1), +x.v.toFixed(4)]),
  }
}
/** the paper's pages as a phone reads them at its text's width (the next fit once the text is known: a display chosen), the
 *  right pane at page n's middle */
async function phoneAtText(name, n) {
  const opened = await chromeLaid(name, {}, PHONE)
  const { page, context } = opened
  await waitFor(page, () => window.__c.reader.probe()['at.text'] != null)
  await page.evaluate(() => window.__c.controller.setDisplay('translation'))
  await page.waitForTimeout(600)
  await page.evaluate((n) => window.__c.reader.do({ do: 'page', side: 'right', page: n }), n)
  await page.waitForTimeout(300)
  await page.evaluate(() => {
    const c = document.getElementById('right')
    c.scrollTop += c.clientHeight / 2
  })
  await page.waitForTimeout(900)
  const cdp = await context.newCDPSession(page)
  return { ...opened, cdp }
}
/** fingers as `fingers` sends them, the second `gap` ms after the first, resting `rest` ms after the move `restAt`; `act`, run
 *  after the move `actAt` (the page changed under the fingers) */
async function fingersResting(page, cdp, steps, { restAt = -1, rest = 0, actAt = -1, act = null } = {}) {
  const pts = (s) => s.map(([x, y], i) => ({ x, y, id: i + 1 }))
  const send = (type, touchPoints) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints })
  await send('touchStart', pts(steps[0].slice(0, 1)))
  await page.waitForTimeout(30)
  await send('touchStart', pts(steps[0]))
  for (let i = 1; i < steps.length; i++) {
    await page.waitForTimeout(16)
    await send('touchMove', pts(steps[i]))
    if (i === restAt) await page.waitForTimeout(rest)
    if (i === actAt && act) await act()
  }
  await page.waitForTimeout(16)
  return () => send('touchEnd', [])
}

if (browserName === 'chromium') {
  for (const [way, from, to] of [
    ['in', 80, 200],
    ['out', 240, 110],
  ])
    await check(
      `pinch one: two fingers ${way} at a phone's text fit, resting 300 ms and moving on: the scroll never moves, one element a pane written, its transform and scale moved in every frame the fingers moved, nothing drawn or committed until they lift; then one commit, the point held where the preview showed it, no frame on no drawn page (s7-long, Chromium's own touches)`,
      async () => {
        const { page, context, errors, cdp } = await phoneAtText('s7-long', 12)
        try {
          const box = await page.evaluate(() => {
            const c = document.getElementById('right')
            const r = c.getBoundingClientRect()
            return { x: r.left + r.width / 2, y: r.top + r.height * 0.45, sx: c.scrollLeft }
          })
          await pinchQuiet(page)
          await pinchWatch(page)
          const at = await pinchFollow(page, 'right', box.x, box.y)
          assert(at, `no page under the fingers ${JSON.stringify(box)}`)
          // (twelve moves spreading or closing, the midpoint carried 30 px down; a rest of 300 ms; six more)
          const a = pinchSteps(box.x, box.y, from, (from + to) / 2, 12, 0, 30)
          const b = pinchSteps(box.x, box.y + 30, (from + to) / 2, to, 6, 0, 0).slice(1)
          const lift = await fingersResting(page, cdp, [...a, ...b], { restAt: 12, rest: 300 })
          await page.waitForTimeout(50)
          const probes = await pinchProbes(page)
          assert(probes >= 2, `no drawn page in the preview's last picture: ${probes} probes`)
          await page.waitForTimeout(50)
          await lift()
          await page.waitForTimeout(900)
          const w = await page.evaluate(() => window.__pw)
          const r = pinchRead(w, { end: w.lifted, shown: ['right'] })
          const out = { startScrollX: box.sx, ...r }
          assert(box.sx > 0, `the view not scrolled across at the text's fit ${JSON.stringify(out)}`)
          assert(!r.scrolled.right && !r.scrollEvents, `the pane scrolled during the gesture ${JSON.stringify(out)}`)
          assert(r.written.right === 1 && r.written.left === 0, `not one element written a pane ${JSON.stringify(out)}`)
          assert(
            r.inputFrames > 10 && !r.still && !r.unscaled,
            `a frame the fingers moved without its step ${JSON.stringify(out)}`,
          )
          assert(!r.canvasesDuring && !r.scalesDuring, `drawn or committed under the fingers ${JSON.stringify(out)}`)
          assert(r.scalesAfter.right === 1, `not one commit at the lift ${JSON.stringify(out)}`)
          assert(r.held !== null && r.held <= 1, `the point held moved at the commit ${JSON.stringify(out)}`)
          assert(r.blank === 0, `a frame showed no drawn page where one was ${JSON.stringify(out)}`)
          assert(!errors.length, errors.join('; '))
          return out
        } finally {
          await context.close()
        }
      },
    )

  for (const [way, dy] of [
    ['in', -6],
    ['out', 6],
  ])
    await check(
      `pinch one: a trackpad's pinch ${way} (Ctrl and the wheel) over both panes: the scroll never moves, one element a pane written, its transform and scale moved in every frame a wheel came in, nothing drawn or committed until its timer; then one commit, the point held where the preview showed it, no frame on no drawn page (s7-long, Chromium's own input)`,
      async () => {
        const { page, context, errors } = await chromeLaid('s7-long', {}, { viewport: { width: 1400, height: 900 } })
        try {
          const cdp = await context.newCDPSession(page)
          await page.evaluate(() => window.__c.reader.do({ do: 'page', side: 'right', page: 12 }))
          await page.waitForTimeout(1500)
          const box = await page.evaluate(() => {
            const c = document.getElementById('right')
            const r = c.getBoundingClientRect()
            return { x: Math.round(r.left + r.width * 0.4), y: Math.round(r.top + r.height * 0.45), w: r.width }
          })
          const shown = await page.evaluate(() =>
            ['left', 'right'].filter((s) => document.getElementById(s).clientWidth > 0),
          )
          await pinchQuiet(page)
          await pinchWatch(page)
          const at = await pinchFollow(page, 'right', box.x, box.y)
          assert(at, `no page under the pointer ${JSON.stringify(box)}`)
          await page.mouse.move(box.x, box.y)
          for (let i = 0; i < 14; i++) {
            await cdp.send('Input.dispatchMouseEvent', {
              type: 'mouseWheel',
              x: box.x,
              y: box.y,
              deltaX: 0,
              deltaY: dy,
              modifiers: 2,
            })
            await page.waitForTimeout(16)
          }
          // (the preview's last picture, before its timer commits it)
          await page.waitForTimeout(30)
          const probes = await pinchProbes(page)
          assert(probes >= 2, `no drawn page in the preview's last picture: ${probes} probes`)
          await page.waitForTimeout(1100)
          const w = await page.evaluate(() => window.__pw)
          // (its end: the commit, the first scale written)
          const end = w.scales.find((s) => s.t > w.second)?.t ?? Number.POSITIVE_INFINITY
          const r = pinchRead(w, { end, shown })
          const out = { shown, ...r }
          assert(shown.length === 2, `not both panes ${JSON.stringify(out)}`)
          assert(!r.scrolled.left && !r.scrolled.right && !r.scrollEvents, `a pane scrolled ${JSON.stringify(out)}`)
          assert(r.written.right === 1 && r.written.left === 1, `not one element written a pane ${JSON.stringify(out)}`)
          assert(
            r.inputFrames > 8 && !r.still && !r.unscaled,
            `a frame a wheel came in without its step ${JSON.stringify(out)}`,
          )
          assert(!r.canvasesDuring && !r.scalesDuring, `drawn or committed during the wheels ${JSON.stringify(out)}`)
          assert(r.scalesAfter.right === 1 && r.scalesAfter.left === 1, `not one commit ${JSON.stringify(out)}`)
          assert(r.held !== null && r.held <= 1, `the point held moved at the commit ${JSON.stringify(out)}`)
          assert(r.blank === 0, `a frame showed no drawn page where one was ${JSON.stringify(out)}`)
          assert(!errors.length, errors.join('; '))
          return out
        } finally {
          await context.close()
        }
      },
    )

  // (a reading, not a gate: the main thread's time a frame while two fingers spread at a phone's text fit, and the commit's, at
  // 1x, 4x and 6x CPU: CDP's own counters over the gesture, divided by the frames it took; the commit from the lift to its scale
  // written, the task that makes it)
  for (const rate of [1, 4, 6])
    await check(
      `pinch one: the main thread's time a step and the commit's, at ${rate}x CPU (s7-long at a phone's text fit; a reading)`,
      async () => {
        const { page, context, errors, cdp } = await phoneAtText('s7-long', 12)
        try {
          await cdp.send('Performance.enable')
          await cdp.send('Emulation.setCPUThrottlingRate', { rate })
          await page.waitForTimeout(400)
          await pinchWatch(page)
          await page.evaluate(() =>
            addEventListener(
              'touchend',
              () => {
                window.__pw.liftAt ??= performance.now()
              },
              { capture: true, passive: true },
            ),
          )
          const metric = async () =>
            Object.fromEntries((await cdp.send('Performance.getMetrics')).metrics.map((m) => [m.name, m.value]))
          const m0 = await metric()
          const lift = await fingersResting(page, cdp, pinchSteps(195, 400, 80, 240, 30, 0, 20))
          const m1 = await metric()
          await lift()
          await page.waitForTimeout(1500)
          const w = await page.evaluate(() => window.__pw)
          await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 })
          const frames = w.frames.filter((f) => f.t >= w.second && f.t <= w.lifted).length
          const ms = (k) => +(((m1[k] - m0[k]) * 1000) / Math.max(1, frames)).toFixed(2)
          const commit = w.scales.find((s) => s.t >= w.liftAt)
          const out = {
            frames,
            taskPerFrame: ms('TaskDuration'),
            scriptPerFrame: ms('ScriptDuration'),
            stylePerFrame: ms('RecalcStyleDuration'),
            layoutPerFrame: ms('LayoutDuration'),
            commitTask: commit ? +(commit.t - w.liftAt).toFixed(1) : null,
            canvasesDuring: w.canvases.filter((t) => t >= w.second && t < w.lifted).length,
          }
          assert(out.canvasesDuring === 0, `drawn while the fingers moved ${JSON.stringify(out)}`)
          assert(!errors.length, errors.join('; '))
          return out
        } finally {
          await context.close()
        }
      },
    )
}

// ---------------------------------------------------------------- the page under the fingers replaced while they are down (§6.8)
// A touch's events go to the element it began on for the touch's whole life, even once that element has left the document
// (Touch Events, Touch.target): replaced under the fingers (the translation's page laid over the original's, a page drawn
// again), it no longer passes them to the pane or the document. Each row with Chromium's own touches; the element under the
// first finger marked before it comes down
/** the topmost element at (x, y), kept as the touch's target to come; its page's number */
const markTarget = (page, x, y) =>
  page.evaluate(
    ([x, y]) => {
      const el = document.elementFromPoint(x, y)
      window.__tgt = el
      return el
        ? {
            tag: el.tagName,
            cls: String(el.className?.baseVal ?? el.className ?? ''),
            page: el.closest('.page')?.dataset.pageNumber ?? null,
          }
        : null
    },
    [x, y],
  )
/** the right pane's stack as it stands: its transform, will-change and min-width (a preview left behind holds them) */
const stackLeft = (page) =>
  page.evaluate(() => {
    const st = document.querySelector('#right > .pdfViewer').style
    return [st.transform, st.willChange, st.minWidth].filter(Boolean).join(' ')
  })
/** the marked target taken out of the document (`removed`), or replaced by a copy of itself, as a page drawn again replaces
 *  its drawing (`copied`) */
const actOn = (page, how) =>
  page.evaluate((how) => {
    const el = window.__tgt
    if (how === 'removed') el.remove()
    else el.replaceWith(el.cloneNode(true))
    return el.isConnected
  }, how)

if (browserName === 'chromium') {
  for (const how of ['removed', 'copied'])
    await check(
      `touch: the element under the first finger ${how} while two fingers zoom: the moves after it still followed, one commit as they lift, nothing left on the stack (s7-long, Chromium's own touches)`,
      async () => {
        const { page, context, errors, cdp } = await phoneAtText('s7-long', 12)
        try {
          const box = await page.evaluate(() => {
            const r = document.getElementById('right').getBoundingClientRect()
            return { x: r.left + r.width / 2, y: r.top + r.height * 0.45 }
          })
          await pinchQuiet(page)
          await pinchWatch(page)
          const steps = pinchSteps(box.x, box.y, 80, 220, 20)
          const target = await markTarget(page, steps[0][0][0], steps[0][0][1])
          assert(target?.page, `no page's element under the first finger ${JSON.stringify(target)}`)
          let actAt = 0
          const lift = await fingersResting(page, cdp, steps, {
            actAt: 6,
            act: async () => {
              actAt = await page.evaluate(() => performance.now())
              await actOn(page, how)
            },
          })
          await page.waitForTimeout(50)
          const during = await stackLeft(page)
          await lift()
          await page.waitForTimeout(900)
          const w = await page.evaluate(() => window.__pw)
          const after = await stackLeft(page)
          // (the transform written after the page changed: a step for each move but the frame's last, which the lift takes)
          const stepsAfter = w.writes.filter((x) => x.side === 'right' && x.t > actAt && x.transform).length
          const scales = w.scales.filter((s) => s.side === 'right' && s.t > actAt).length
          const out = { target, stepsAfter, movesAfter: steps.length - 1 - 6, scaleAt: scaleIn(during), scales, after }
          assert(stepsAfter >= out.movesAfter - 3, `the moves after it not followed ${JSON.stringify(out)}`)
          assert(scales === 1, `not one commit as they lifted ${JSON.stringify(out)}`)
          assert(after === '', `a preview left on the stack ${JSON.stringify(out)}`)
          assert(!errors.length, errors.join('; '))
          return out
        } finally {
          await context.close()
        }
      },
    )

  await check(
    "touch: two fingers down while the translation's pages are laid over the original's, the page under them replaced as they rest: followed after it, one commit as they lift, nothing left on the stack (s7-long, a paper being prepared, Chromium's own touches)",
    async () => {
      const seg = indexOf['s7-long'].seg
      modes[seg] = { kind: 'not-opened', prepareMs: 1500 }
      const { page, context, errors } = await newPage({ ...PHONE, path: 'chrome.html' })
      try {
        await page.evaluate((n) => window.__c.open(n, {}), 's7-long')
        // (the original drawn on the right before the layer comes)
        await waitFor(page, () => !!document.querySelector('#right .page canvas'), null, 25_000)
        await page.waitForTimeout(300)
        const cdp = await context.newCDPSession(page)
        const box = await page.evaluate(() => {
          const r = document.getElementById('right').getBoundingClientRect()
          return { x: r.left + r.width / 2, y: r.top + r.height * 0.4 }
        })
        await pinchWatch(page)
        const steps = pinchSteps(box.x, box.y, 80, 200, 16)
        const target = await markTarget(page, steps[0][0][0], steps[0][0][1])
        assert(target?.page, `no page's element under the first finger ${JSON.stringify(target)}`)
        let actAt = 0
        const lift = await fingersResting(page, cdp, steps, {
          actAt: 4,
          // (the fingers rest until the page under them is laid: its original's element out of the document)
          act: async () => {
            await waitFor(page, () => !window.__tgt.isConnected, null, 20_000)
            actAt = await page.evaluate(() => performance.now())
          },
        })
        await page.waitForTimeout(50)
        await lift()
        await page.waitForTimeout(900)
        const w = await page.evaluate(() => window.__pw)
        const after = await stackLeft(page)
        const stepsAfter = w.writes.filter((x) => x.side === 'right' && x.t > actAt && x.transform).length
        const scales = w.scales.filter((s) => s.side === 'right' && s.t > actAt).length
        const laid = await page.evaluate(() => window.__c.reader.probe().laidPages ?? 0)
        const out = { target, laid, stepsAfter, movesAfter: steps.length - 1 - 4, scales, after }
        assert(laid > 0, `the translation not laid ${JSON.stringify(out)}`)
        assert(stepsAfter >= out.movesAfter - 3, `the moves after it not followed ${JSON.stringify(out)}`)
        assert(scales === 1, `not one commit as they lifted ${JSON.stringify(out)}`)
        assert(after === '', `a preview left on the stack ${JSON.stringify(out)}`)
        assert(!errors.filter((e) => !/status of 404/.test(e)).length, errors.join('; '))
        return out
      } finally {
        delete modes[seg]
        await context.close()
      }
    },
  )

  await check(
    "touch: the element under the fingers removed, then the touch cancelled: the preview committed once, nothing left on the stack (s7-long, Chromium's own touches)",
    async () => {
      const { page, context, errors, cdp } = await phoneAtText('s7-long', 12)
      try {
        await pinchQuiet(page)
        await pinchWatch(page)
        const steps = pinchSteps(195, 420, 80, 200, 10)
        const target = await markTarget(page, steps[0][0][0], steps[0][0][1])
        assert(target?.page, `no page's element under the first finger ${JSON.stringify(target)}`)
        await fingersResting(page, cdp, steps, { actAt: 4, act: () => actOn(page, 'removed') })
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] })
        await page.waitForTimeout(900)
        const w = await page.evaluate(() => window.__pw)
        const out = { target, scales: w.scales.filter((s) => s.side === 'right').length, after: await stackLeft(page) }
        assert(out.scales === 1 && out.after === '', `the preview outlived its cancelled touch ${JSON.stringify(out)}`)
        assert(!errors.length, errors.join('; '))
        return out
      } finally {
        await context.close()
      }
    },
  )

  await check(
    "touch: two fingers whose end never reaches the reader are ended by the next touch: their preview committed once, nothing left on the stack, the touch after them its own (s7-long, Chromium's own touches)",
    async () => {
      const { page, context, errors, cdp } = await phoneAtText('s7-long', 12)
      try {
        await pinchQuiet(page)
        await pinchWatch(page)
        // (the fingers' end held from every listener of the page: stopped where it enters the window)
        await page.evaluate(() => {
          window.__block = (e) => {
            if (window.__blocking) e.stopImmediatePropagation()
          }
          window.__blocking = true
          for (const t of ['touchend', 'touchcancel']) addEventListener(t, window.__block, { capture: true })
        })
        const lift = await fingersResting(page, cdp, pinchSteps(195, 420, 80, 200, 10))
        await lift()
        await page.waitForTimeout(400)
        const stuck = await stackLeft(page)
        await page.evaluate(() => {
          window.__blocking = false
        })
        // (a finger down and up elsewhere on the pages)
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 120, y: 600, id: 9 }] })
        await page.waitForTimeout(40)
        await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
        await page.waitForTimeout(900)
        const w = await page.evaluate(() => window.__pw)
        const out = { stuck, scales: w.scales.filter((s) => s.side === 'right').length, after: await stackLeft(page) }
        assert(out.scales === 1 && out.after === '', `the preview outlived its fingers ${JSON.stringify(out)}`)
        assert(!errors.length, errors.join('; '))
        return out
      } finally {
        await context.close()
      }
    },
  )

  await check(
    "touch: the panes swapped or the display changed under two fingers commit their preview at once; the rest of the gesture moves nothing and commits nothing (s7-long, two panes, Chromium's own touches)",
    async () => {
      const out = {}
      for (const how of ['swapped', 'display']) {
        const { page, context, errors, cdp } = await touchLaid('s7-long', TABLET, 12)
        try {
          await pinchQuiet(page)
          await pinchWatch(page)
          const r = await page.evaluate(() => {
            const b = document.getElementById('right').getBoundingClientRect()
            return { x: b.left + b.width / 2, y: b.top + b.height / 2 }
          })
          let actAt = 0
          const lift = await fingersResting(page, cdp, pinchSteps(r.x, r.y, 100, 200, 14), {
            actAt: 5,
            act: async () => {
              actAt = await page.evaluate(() => performance.now())
              await page.evaluate(
                (how) =>
                  how === 'swapped'
                    ? window.__c.controller.setPrefs({ swapped: true })
                    : window.__c.controller.setDisplay('translation'),
                how,
              )
              await page.waitForTimeout(100)
            },
          })
          const atLift = await page.evaluate(() => performance.now())
          await lift()
          await page.waitForTimeout(900)
          const w = await page.evaluate(() => window.__pw)
          out[how] = {
            stepsAfter: w.writes.filter((x) => x.side === 'right' && x.t > actAt + 100 && x.transform).length,
            scalesAfterLift: w.scales.filter((s) => s.t > atLift).length,
            after: await stackLeft(page),
          }
          assert(!errors.length, errors.join('; '))
        } finally {
          await context.close()
        }
      }
      const wrong = Object.entries(out).filter(([, x]) => x.stepsAfter || x.scalesAfterLift || x.after)
      assert(!wrong.length, `the preview outlived its panes ${JSON.stringify(out)}`)
      return out
    },
  )

  await check(
    "touch: after two fingers whose page was replaced under them, one finger's tap is a tap again: the other pane levelled to it (sync off, two panes; Chromium's own touches)",
    async () => {
      const { page, context, errors, cdp } = await touchLaid('s7-long', TABLET)
      try {
        const send = (type, touchPoints) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints })
        await page.evaluate(() => window.__c.reader.do({ do: 'set', prefs: { sync: false } }))
        await page.waitForTimeout(300)
        await page.evaluate(() => window.__c.reader.do({ do: 'page', side: 'left', page: 9 }))
        await page.evaluate(() => window.__c.reader.do({ do: 'page', side: 'right', page: 3 }))
        await page.waitForTimeout(900)
        const r = await page.evaluate(() => {
          const b = document.getElementById('right').getBoundingClientRect()
          const l = document.getElementById('left').getBoundingClientRect()
          return {
            x: b.left + b.width / 2,
            y: b.top + b.height / 2,
            lx: l.left + l.width / 2,
            ly: l.top + l.height / 2,
          }
        })
        // (two fingers, the element under the first removed as they move, then lifted)
        await markTarget(page, r.x - 40, r.y)
        const lift = await fingersResting(page, cdp, pinchSteps(r.x, r.y, 80, 120, 6), {
          actAt: 2,
          act: () => actOn(page, 'removed'),
        })
        await lift()
        await page.waitForTimeout(900)
        const leftBefore = await pagePointAt(page, r.lx, r.ly)
        // (one finger's tap on the right)
        await send('touchStart', [{ x: r.x, y: r.y + 60, id: 5 }])
        await page.waitForTimeout(40)
        await send('touchEnd', [])
        await page.waitForTimeout(1200)
        const leftAfter = await pagePointAt(page, r.lx, r.ly)
        const rightAt = await pagePointAt(page, r.x, r.y + 60)
        const out = { leftBefore, leftAfter, rightAt }
        assert(
          leftAfter && rightAt && leftAfter.n === rightAt.n,
          `the tap after the gesture levelled nothing ${JSON.stringify(out)}`,
        )
        assert(!errors.length, errors.join('; '))
        return out
      } finally {
        await context.close()
      }
    },
  )
}

// ---------------------------------------------------------------- a touch screen's fits (§6.8): the paper opened at its text's
// width, a double tap fitting the block under the finger. Each row in Chromium (its own touches, CDP) and WebKit (Playwright's
// taps, touch events alone: no click follows them there); Firefox has no touch screen to emulate. The fit's rule, as the panes
// apply it: max(the page fit, min(1, (the pane - 40) / the text's width)), 40 px PDF.js's own page-width padding
/** an iPhone 15's window as Safari's expanded bars leave it (393 x 659 CSS px at 3 device pixels), a touch screen */
const FIT_PHONE = { viewport: { width: 393, height: 659 }, dpr: 3, touch: true }
/** the text of a fixture's paper by TeX's measure, as its parts state it: the extent of its first page's lines' measures (PDF
 *  units), and each page's lines (their measure and band); its first page's width (PDF units), as its PDF states it (our
 *  fixtures' MediaBox, written plain) */
function textOf(name) {
  const b = fixtures[name].bundle
  const head = JSON.parse(readFileSync(join(b, 'head.json'), 'utf8'))
  const pages = head.parts.map((d, i) =>
    d
      ? JSON.parse(readFileSync(join(b, `${d}.part`), 'utf8'))
          .flows.flat()
          .flatMap((m) =>
            m.lines.filter((l) => l[0] === i + 1).map((l) => ({ m0: l[7], m1: l[8], y0: l[6], y1: l[5] })),
          )
      : [],
  )
  const first = pages.find((p) => p.length) ?? []
  const box = /\/MediaBox \[\s*([\d.]+) [\d.]+ ([\d.]+)/.exec(readFileSync(fixtures[name].pdf, 'latin1'))
  return {
    block: [Math.min(...first.map((l) => l.m0)), Math.max(...first.map((l) => l.m1))],
    pages,
    pageW: box ? Number(box[2]) - Number(box[1]) : null,
  }
}
/** the right pane's view: its box, page n's box, the scale and the zoom the reader states, the visual viewport's scale,
 *  whether the primary pointer is coarse */
const fitView = (page, n = 1) =>
  page.evaluate((n) => {
    const c = document.getElementById('right')
    const b = c.getBoundingClientRect()
    const p = c.querySelector(`.page[data-page-number="${n}"]`).getBoundingClientRect()
    const scale = window.__c.reader.state().view.scale
    return {
      pane: { left: b.left + c.clientLeft, width: c.clientWidth, top: b.top, height: c.clientHeight },
      page: { left: p.left, top: p.top, width: p.width, height: p.height },
      scale,
      zoom: window.__c.reader.state().view.zoom,
      vv: visualViewport.scale,
      coarse: matchMedia('(pointer: coarse)').matches,
    }
  }, n)
/** the fit's scale in a pane of width `w` for a block `b` PDF units wide, the page `pt` wide: the rule's */
const fitRule = (w, pt, b) => Math.max((w - 40) / (pt * (96 / 72)), Math.min(1, (w - 40) / (b * (96 / 72))))
/** where a block [x0, x1] of page n (PDF units) stands on the screen, as the view shows it, the page `pt` wide */
const blockOnScreen = (v, [x0, x1], pt) => {
  const k = v.page.width / pt
  return { left: v.page.left + x0 * k, right: v.page.left + x1 * k }
}
/** a paper of mixed page sizes as the panes show it: the scale and the zoom the reader states; each pane shown (null where it is
 *  out of the display): its box, the page in view as the reader states it (the left's PDF.js's current page, which its preset
 *  fitted; the right's by PDF.js's own rule, panes.ts pageInView), the laid width of pages 1 and 2 (CSS px) */
const mixedView = (page) =>
  page.evaluate(() => {
    const v = window.__c.reader.state().view
    const pane = (id) => {
      const c = document.getElementById(id)
      if (!c?.clientWidth) return null
      const w = (n) => c.querySelector(`.page[data-page-number="${n}"]`)?.getBoundingClientRect().width ?? null
      return { width: c.clientWidth, height: c.clientHeight, page: v.sides[id].page, w1: w(1), w2: w(2) }
    }
    return { scale: v.scale, zoom: v.zoom, left: pane('left'), right: pane('right') }
  })
/** the first page's fit (PDF-READER §3) in a pane w x h: s1-columns' first page, a letter page (612 x 792 pt); `single`, a
 *  single display, where the reading width bounds the page's width */
const firstFit = (kind, w, h, single) =>
  kind === 'page-fit'
    ? Math.min((w - 40) / (612 * (96 / 72)), (h - 5) / (792 * (96 / 72)))
    : (single && w - 40 > 1060 ? 1060 : w - 40) / (612 * (96 / 72))
/** what a step of mixedView breaks of the one scale: the panes `display` shows not shown, page 2 (the landscape page) not the
 *  page in view of each, the scale not `want` (within its last bits), the two panes' pages not of one width, page 2 not laid at
 *  the scale (its box rounded down to the device's pixels); [] where none */
function oneScaleWrong(k, v, display, want) {
  const shown = display === 'original' ? ['left'] : display === 'translation' ? ['right'] : ['left', 'right']
  const wrong = []
  for (const side of ['left', 'right'])
    if (!!v[side] !== shown.includes(side)) wrong.push(`${k}: the ${side} pane ${v[side] ? 'shown' : 'not shown'}`)
  for (const side of shown) {
    const p = v[side]
    if (!p) continue
    if (p.page !== 2) wrong.push(`${k}: the ${side} pane at page ${p.page}`)
    if (p.w2 === null || Math.abs(p.w2 - 792 * (96 / 72) * v.scale) > 1)
      wrong.push(`${k}: the ${side} pane's page 2 ${p.w2} wide`)
  }
  if (!(Math.abs(v.scale - want) < 1e-9)) wrong.push(`${k}: the scale ${v.scale}, the first page's ${want}`)
  if (v.left && v.right && (Math.abs(v.left.w1 - v.right.w1) > 0.01 || Math.abs(v.left.w2 - v.right.w2) > 0.01))
    wrong.push(`${k}: the panes' pages of two widths`)
  return wrong
}
/** two taps at (x, y): Chromium's own touches (CDP), WebKit's taps (Playwright's touchscreen), `gap` ms between them */
async function doubleTap(page, cdp, x, y, gap = 120) {
  for (let i = 0; i < 2; i++) {
    if (cdp) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y, id: 1 }] })
      await page.waitForTimeout(40)
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    } else await page.touchscreen.tap(x, y)
    if (!i) await page.waitForTimeout(gap)
  }
}

if (browserName !== 'firefox') {
  for (const name of ['s1-columns', 's5-links'])
    await check(
      `fit: on a coarse pointer at 393 px the paper opens at the page's fit while its text is unknown (no part is read before the layer's gate) and nothing changes by itself once it is known; the next fit (a display chosen) lands at the text's width, no line of the text block outside the pane, the browser's page unzoomed (${name}, ${browserName})`,
      async () => {
        const { page, context, errors } = await chromeLaid(name, {}, FIT_PHONE)
        try {
          const t = textOf(name)
          const v0 = await fitView(page)
          const pageFit = (v0.pane.width - 40) / (t.pageW * (96 / 72))
          // (the paper's text known: its first page's part read, as the composer lays it)
          await waitFor(page, () => window.__c.reader.probe()['at.text'] != null)
          await page.waitForTimeout(400)
          const known = await fitView(page)
          await page.evaluate(() => window.__c.controller.setDisplay('translation'))
          await page.waitForTimeout(700)
          const v = await fitView(page)
          const want = fitRule(v.pane.width, t.pageW, t.block[1] - t.block[0])
          const on = blockOnScreen(v, t.block, t.pageW)
          const out = {
            pane: v.pane.width,
            open: +v0.scale.toFixed(4),
            known: +known.scale.toFixed(4),
            scale: +v.scale.toFixed(4),
            want: +want.toFixed(4),
            pageFit: +pageFit.toFixed(4),
            zoom: v.zoom,
            body10pt: +(10 * (96 / 72) * v.scale).toFixed(2),
            block: {
              left: +(on.left - v.pane.left).toFixed(1),
              right: +(v.pane.left + v.pane.width - on.right).toFixed(1),
            },
            vv: v.vv,
            coarse: v.coarse,
          }
          assert(v.coarse, `the pointer not coarse ${JSON.stringify(out)}`)
          assert(
            Math.abs(v0.scale - pageFit) < 0.002 && known.scale === v0.scale && v0.zoom === 'text-width',
            `not the page's fit at the open, kept as the text came ${JSON.stringify(out)}`,
          )
          assert(Math.abs(v.scale - want) < 0.002, `not the text's width ${JSON.stringify(out)}`)
          assert(
            out.block.left >= 0 && out.block.right >= 0,
            `a line of the text block outside the pane ${JSON.stringify(out)}`,
          )
          assert(
            Math.abs(out.block.left - out.block.right) <= 2,
            `the block not in the pane's middle ${JSON.stringify(out)}`,
          )
          assert(v.vv === 1, `the browser's page zoomed ${JSON.stringify(out)}`)
          assert(!errors.length, errors.join('; '))
          return out
        } finally {
          await context.close()
        }
      },
    )

  await check(
    `fit: a fine pointer at 393 px and a coarse one at 1180 px in one display open as today, at the page's fit (the coarse one's the text's fit, the page's there) (${browserName})`,
    async () => {
      const out = {}
      for (const [k, o, display] of [
        ['fine-393', { ...FIT_PHONE, touch: false }, null],
        ['coarse-1180', { viewport: { width: 1180, height: 820 }, dpr: 2, touch: true }, 'translation'],
        ['fine-1180', { viewport: { width: 1180, height: 820 }, dpr: 2, touch: false }, 'translation'],
      ]) {
        const { page, context, errors } = await chromeLaid('s1-columns', {}, o)
        try {
          if (display) {
            await page.evaluate((d) => window.__c.controller.setDisplay(d), display)
            await page.waitForTimeout(600)
          }
          const v = await fitView(page)
          const room = v.pane.width - 40
          out[k] = {
            scale: +v.scale.toFixed(4),
            pageFit: +(Math.min(room, 1060) / (textOf('s1-columns').pageW * (96 / 72)) || 0).toFixed(4),
            zoom: v.zoom,
            coarse: v.coarse,
          }
          assert(!errors.length, errors.join('; '))
        } finally {
          await context.close()
        }
      }
      const wrong = Object.entries(out).filter(
        ([, x]) => Math.abs(x.scale - x.pageFit) > 0.002 || x.zoom !== (x.coarse ? 'text-width' : 'page-width'),
      )
      assert(!wrong.length, `not today's page fit ${JSON.stringify(out)}`)
      assert(out['coarse-1180'].coarse && !out['fine-393'].coarse, `the pointers ${JSON.stringify(out)}`)
      return out
    },
  )

  await check(
    `fit: a rotation fits the text's width again once it is known, 393 x 659 to 734 x 343 and back (${browserName})`,
    async () => {
      const { page, context, errors } = await chromeLaid('s1-columns', {}, FIT_PHONE)
      try {
        const t = textOf('s1-columns')
        await waitFor(page, () => window.__c.reader.probe()['at.text'] != null)
        const rows = []
        for (const [w, h] of [
          [734, 343],
          [393, 659],
        ]) {
          await page.setViewportSize({ width: w, height: h })
          await page.waitForTimeout(700)
          const v = await fitView(page)
          const want = fitRule(v.pane.width, t.pageW, t.block[1] - t.block[0])
          const on = blockOnScreen(v, t.block, t.pageW)
          rows.push({
            w,
            scale: +v.scale.toFixed(4),
            want: +want.toFixed(4),
            zoom: v.zoom,
            left: +(on.left - v.pane.left).toFixed(1),
            right: +(v.pane.left + v.pane.width - on.right).toFixed(1),
          })
        }
        const wrong = rows.filter((r) => Math.abs(r.scale - r.want) > 0.002 || r.left < 0 || r.right < 0)
        assert(!wrong.length, `not fitted again ${JSON.stringify(rows)}`)
        assert(!errors.length, errors.join('; '))
        return rows
      } finally {
        await context.close()
      }
    },
  )

  await check(
    `tap: a double tap on a paragraph of the two-column fixture fits its column about the finger, a second goes to the page fit, a third back; each committed once; the browser's page unzoomed throughout (${browserName})`,
    async () => {
      const { page, context, errors } = await chromeLaid('s1-columns', {}, FIT_PHONE)
      const cdp = browserName === 'chromium' ? await context.newCDPSession(page) : null
      try {
        // (the page's text known: its part read, as the composer lays it)
        await waitFor(page, () => window.__c.reader.probe()['at.text'] != null)
        await page.waitForTimeout(400)
        const t = textOf('s1-columns')
        // (a line of the left column's second paragraph, ord 3: PDF units 150 across, its band about 570 up)
        const column = [72, 293],
          at = [150, 572]
        const pointOf = (v) => {
          const k = v.page.width / t.pageW
          return [v.page.left + at[0] * k, v.page.top + (v.page.height / k - at[1]) * k]
        }
        const v0 = await fitView(page)
        const [x, y] = pointOf(v0)
        await touchWatch(page)
        const rows = []
        for (let i = 0; i < 3; i++) {
          const before = await page.evaluate(() => window.__touch.scales.length)
          // (the point of the page under the finger, before: where it is after the double tap, its height on the screen)
          const under = await pagePointAt(page, x, y)
          await doubleTap(page, cdp, x, y)
          await page.waitForTimeout(900)
          const v = await fitView(page)
          const writes = await page.evaluate((n) => {
            // (each pane's scale as written, a value once however many of the element's style changes its task makes)
            const w = window.__touch.scales.slice(n)
            const changes = (side) =>
              w.filter((s) => s.side === side).filter((s, i, all) => i === 0 || s.v !== all[i - 1].v).length
            return { left: changes('left'), right: changes('right') }
          }, before)
          const on = blockOnScreen(v, column, t.pageW)
          const now = under && (await screenOfPagePoint(page, under))
          rows.push({
            scale: +v.scale.toFixed(4),
            zoom: v.zoom,
            left: +(on.left - v.pane.left).toFixed(1),
            right: +(v.pane.left + v.pane.width - on.right).toFixed(1),
            dy: now ? +(now.y - y).toFixed(1) : null,
            writes,
          })
        }
        const w = await page.evaluate(() => window.__touch)
        const pageFit = (v0.pane.width - 40) / (t.pageW * (96 / 72))
        const fit = Math.round(fitRule(v0.pane.width, t.pageW, column[1] - column[0]) * 100) / 100
        const out = { open: +v0.scale.toFixed(4), fit, pageFit: +pageFit.toFixed(4), rows, vvMax: Math.max(...w.vv) }
        const [a, b, c] = rows
        // (opened at the page's fit: the text unknown when the panes first laid the pages)
        assert(Math.abs(v0.scale - pageFit) < 0.002, `the open ${JSON.stringify(out)}`)
        assert(a.scale === fit && c.scale === fit, `the column not fitted ${JSON.stringify(out)}`)
        assert(
          Math.abs(b.scale - Math.round(pageFit * 100) / 100) <= 0.0051 && b.zoom === 'page-width',
          `not the page fit ${JSON.stringify(out)}`,
        )
        // (in the pane's middle within 2 px: the commit's scroll lands on a whole px, the page's box is rounded to the device's
        // pixels, 815 px of a page 816 wide at its natural size, and the preview plans in exact numbers)
        for (const r of [a, c])
          assert(
            r.left >= 0 && r.right >= 0 && Math.abs(r.left - r.right) <= 4,
            `the column not in the pane ${JSON.stringify(out)}`,
          )
        // (zooming in, what is under the finger stays under it; zooming out to the page fit near the paper's top, the scroll's
        // end holds the page lower, read and not judged)
        assert(
          [a, c].every((r) => r.dy !== null && Math.abs(r.dy) <= 2),
          `the point under the finger moved ${JSON.stringify(out)}`,
        )
        assert(
          rows.every((r) => r.writes.left === 1 && r.writes.right === 1),
          `not committed once ${JSON.stringify(out)}`,
        )
        assert(out.vvMax === 1, `the browser's page zoomed ${JSON.stringify(out)}`)
        assert(!errors.length, errors.join('; '))
        return out
      } finally {
        await context.close()
      }
    },
  )

  await check(
    `tap: a double tap on a link zooms nothing (Chromium: its first tap opens the link's preview), its listeners passive and none for touchmove, read while each finger is down on the pane, the document and the touch's own element, where the touch follower listens (${browserName})`,
    async () => {
      const { page, context, errors } = await chromeLaid('s5-links', {}, FIT_PHONE)
      const cdp = browserName === 'chromium' ? await context.newCDPSession(page) : null
      try {
        await page.waitForTimeout(600)
        const link = await page.evaluate(() => {
          window.__sheet = false
          new MutationObserver(() => {
            if (document.querySelector('dialog.axt-sheet[open]')) window.__sheet = true
          }).observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['open'] })
          const c = document.getElementById('right')
          const b = c.getBoundingClientRect()
          const a = [...c.querySelectorAll('a.axt-link')].find((x) => {
            const r = x.getBoundingClientRect()
            return r.width > 0 && r.top > b.top && r.bottom < b.bottom
          })
          const r = a?.getBoundingClientRect()
          return r ? { x: r.left + r.width / 2, y: r.top + r.height / 2 } : null
        })
        assert(link, 'no link in view')
        const s0 = await scaleOf(page)
        await touchWatch(page)
        /** the touch listeners of the object `expression` names, `type` and `:blocking` where it is not passive (Chromium) */
        const touchListeners = async (expression) => {
          const { result } = await cdp.send('Runtime.evaluate', { expression })
          if (!result.objectId) return null
          const { listeners } = await cdp.send('DOMDebugger.getEventListeners', { objectId: result.objectId })
          return listeners
            .filter((x) => x.type.startsWith('touch'))
            .map((x) => `${x.type}${x.passive ? '' : ':blocking'}`)
            .sort()
        }
        // (Chromium: each tap's finger down, the listeners read on the pane, the document and the element the touch came down
        // on, where the touch follower binds its own while the finger is down (zoom-gesture.ts followTouches), then lifted)
        const during = []
        if (cdp)
          for (let i = 0; i < 2; i++) {
            await cdp.send('Input.dispatchTouchEvent', {
              type: 'touchStart',
              touchPoints: [{ x: link.x, y: link.y, id: 1 }],
            })
            during.push({
              pane: await touchListeners("document.getElementById('right')"),
              document: await touchListeners('document'),
              element: await touchListeners(`document.elementFromPoint(${link.x}, ${link.y})`),
              on: await page.evaluate(
                ([x, y]) => {
                  const e = document.elementFromPoint(x, y)
                  return e
                    ? `${e.tagName.toLowerCase()}${e.className ? `.${String(e.className).split(' ')[0]}` : ''}`
                    : null
                },
                [link.x, link.y],
              ),
            })
            await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
            if (!i) await page.waitForTimeout(120)
          }
        else await doubleTap(page, cdp, link.x, link.y)
        await page.waitForTimeout(900)
        const w = await page.evaluate(() => window.__touch)
        const out = {
          s0,
          s1: await scaleOf(page),
          sheet: await page.evaluate(() => window.__sheet),
          vvMax: Math.max(...w.vv),
          during,
        }
        assert(out.s1 === s0, `zoomed ${JSON.stringify(out)}`)
        assert(!cdp || out.sheet, `the link's preview not opened ${JSON.stringify(out)}`)
        assert(out.vvMax === 1, `the browser's page zoomed ${JSON.stringify(out)}`)
        assert(
          during.every((d) =>
            [d.pane, d.document, d.element].every(
              (l) => !l?.some((x) => x.includes('touchmove') || x.includes(':blocking')),
            ),
          ),
          `listeners ${JSON.stringify(out)}`,
        )
        // (the reading sees the follower: the first finger down on the link, its element holds the follower's end, passive)
        assert(
          !cdp || during[0]?.element?.includes('touchend'),
          `the touch's element read no follower ${JSON.stringify(out)}`,
        )
        assert(!errors.length, errors.join('; '))
        return out
      } finally {
        await context.close()
      }
    },
  )

  await check(
    `fit: one scale for a paper of mixed page sizes under a finger, its first page's whatever page is in view: two panes sideways (734 x 340), a double tap in and out on page 1's column, the landscape page brought into view and the window widened (760 x 340); the original alone there at the text's fit, the translation alone likewise, at the page's width once it is chosen, and the original alone then too (s1-columns, ${browserName})`,
    async () => {
      const { page, context, errors } = await chromeLaid(
        's1-columns',
        {},
        { ...FIT_PHONE, viewport: { width: 734, height: 340 } },
      )
      const cdp = browserName === 'chromium' ? await context.newCDPSession(page) : null
      try {
        await waitFor(page, () => window.__c.reader.probe()['at.text'] != null)
        await page.waitForTimeout(400)
        const t = textOf('s1-columns')
        // (a point of a line of the first page's left column (its measure 72..293 pt) on the left pane, where no link is)
        const one = await page.evaluate(
          (lines) => {
            const r = document.querySelector('#left .page[data-page-number="1"]').getBoundingClientRect()
            const k = r.width / 612
            for (const l of lines) {
              const p = [r.left + ((l.m0 + l.m1) / 2) * k, r.top + (792 - (l.y0 + l.y1) / 2) * k]
              if (
                p[1] > r.top &&
                p[1] < Math.min(r.bottom, innerHeight - 40) &&
                !document.elementFromPoint(...p)?.closest('a')
              )
                return p
            }
            return null
          },
          t.pages[0].filter((l) => l.m1 < 300),
        )
        assert(one, 'no line of the first column in view')
        await doubleTap(page, cdp, ...one)
        await page.waitForTimeout(900)
        await doubleTap(page, cdp, ...one)
        await page.waitForTimeout(900)
        const out = await mixedView(page)
        const steps = {}
        const at = async (k, f) => {
          await f()
          await page.waitForTimeout(600)
          steps[k] = await mixedView(page)
        }
        await at('landscape', () => page.evaluate(() => window.__c.reader.do({ do: 'page', side: 'left', page: 2 })))
        await at('wider', () => page.setViewportSize({ width: 760, height: 340 }))
        await at('original', () => page.evaluate(() => window.__c.controller.setDisplay('original')))
        await at('translation', () => page.evaluate(() => window.__c.controller.setDisplay('translation')))
        await at('translationWidth', () => page.evaluate(() => window.__c.controller.zoomTo('page-width')))
        // (one side as before: the fit chosen stands, §3)
        await at('originalWidth', () => page.evaluate(() => window.__c.controller.setDisplay('original')))
        const T = t.block[1] - t.block[0]
        const pane = (v) => v.left ?? v.right
        const wants = {
          // (the tap's return: the first page's fit at PDF.js's hundredth, a zoom's commit; nothing refits it in view of page 2)
          landscape: Math.round(firstFit('page-width', pane(out).width, 0, false) * 100) / 100,
          wider: firstFit('page-width', steps.wider.left?.width ?? 0, 0, false),
          original: fitRule(steps.original.left?.width ?? 0, 612, T),
          originalWidth: firstFit('page-width', steps.originalWidth.left?.width ?? 0, 0, true),
          translation: fitRule(steps.translation.right?.width ?? 0, 612, T),
          translationWidth: firstFit('page-width', steps.translationWidth.right?.width ?? 0, 0, true),
        }
        const display = (k) =>
          k.startsWith('original') ? 'original' : k.startsWith('translation') ? 'translation' : 'bilingual'
        const wrong = [
          ...(out.zoom === 'page-width' ? [] : [`the tap out: zoom ${out.zoom}`]),
          ...Object.entries(steps).flatMap(([k, v]) =>
            oneScaleWrong(k, v, display(k), k === 'landscape' ? v.scale : wants[k]),
          ),
          ...(Math.abs(steps.landscape.scale - wants.landscape) <= 0.0051 ? [] : ['landscape: not the tap out']),
        ]
        const shown = { tapOut: out, ...steps, wants }
        assert(!wrong.length, `${wrong.join('; ')} ${JSON.stringify(shown)}`)
        assert(!errors.length, errors.join('; '))
        return Object.fromEntries(Object.entries(steps).map(([k, v]) => [k, +v.scale.toFixed(4)]))
      } finally {
        await context.close()
      }
    },
  )
}

await check(
  `fit: one scale for a paper of mixed page sizes, its first page's fit, in both panes whatever page is in view: a mouse at its landscape page across a resize (1000 to 1100 x 700), the menu's page fit and width there, the original alone chosen there and resized (900 x 700), the translation alone, side by side again (s1-columns, ${browserName})`,
  async () => {
    const { page, context, errors } = await chromeLaid(
      's1-columns',
      {},
      { viewport: { width: 1000, height: 700 }, touch: false },
    )
    try {
      const steps = {}
      const at = async (k, f) => {
        await f()
        await page.waitForTimeout(600)
        steps[k] = await mixedView(page)
      }
      await page.evaluate(() => window.__c.reader.do({ do: 'page', side: 'left', page: 2 }))
      await page.waitForTimeout(600)
      await at('resized', () => page.setViewportSize({ width: 1100, height: 700 }))
      await at('menuFit', () => page.evaluate(() => window.__c.controller.zoomTo('page-fit')))
      await at('menuWidth', () => page.evaluate(() => window.__c.controller.zoomTo('page-width')))
      await at('original', () => page.evaluate(() => window.__c.controller.setDisplay('original')))
      await at('originalResized', () => page.setViewportSize({ width: 900, height: 700 }))
      await at('translation', () => page.evaluate(() => window.__c.controller.setDisplay('translation')))
      await at('bilingual', () => page.evaluate(() => window.__c.controller.setDisplay('bilingual')))
      const display = (k) => (k.startsWith('original') ? 'original' : k === 'translation' ? 'translation' : 'bilingual')
      const wants = Object.fromEntries(
        Object.entries(steps).map(([k, v]) => {
          const p = v.left ?? v.right
          return [
            k,
            firstFit(
              k === 'menuFit' ? 'page-fit' : 'page-width',
              p?.width ?? 0,
              p?.height ?? 0,
              display(k) !== 'bilingual',
            ),
          ]
        }),
      )
      const wrong = Object.entries(steps).flatMap(([k, v]) => oneScaleWrong(k, v, display(k), wants[k]))
      assert(!wrong.length, `${wrong.join('; ')} ${JSON.stringify({ steps, wants })}`)
      assert(!errors.length, errors.join('; '))
      return Object.fromEntries(Object.entries(steps).map(([k, v]) => [k, +v.scale.toFixed(4)]))
    } finally {
      await context.close()
    }
  },
)

await check(
  `fit: a link inside the paper followed on the left pane takes its destination's zoom as the right pane does, a fit the paper's own (its first page's), never PDF.js's fit of the page in view: FitH and Fit from the landscape page, and an XYZ zoom (s1-columns, ${browserName})`,
  async () => {
    const { page, context, errors } = await newPage({ viewport: { width: 1100, height: 700 } })
    try {
      await page.evaluate((u) => window.__h.open(u), indexOf['s1-columns'].original)
      await waitFor(page, () => window.__h.marks.some((m) => m.what === 'drawn' && m.side === 'left' && m.page === 1))
      /** the left pane at the landscape page, then a jump from it to page 1 by `dest` (its explicit form: the page's index) */
      const go = async (dest) => {
        await page.evaluate(() => window.__h.panes.goToPage('left', 2))
        await page.waitForTimeout(400)
        const from = await page.evaluate(() => window.__h.panes.pageOf('left'))
        await page.evaluate(
          (dest) => window.__h.panes.goTo({ page: 1, dest }, { side: 'left', keyboard: false, room: 0 }),
          dest,
        )
        await page.waitForTimeout(400)
        return page.evaluate((from) => {
          const p = window.__h.panes,
            c = p.containerOf('left')
          return { from, to: p.pageOf('left'), scale: p.scale, zoom: p.zoom, w: c.clientWidth, h: c.clientHeight }
        }, from)
      }
      const rows = {
        fitH: await go([0, { name: 'FitH' }, 792]),
        fit: await go([0, { name: 'Fit' }]),
        xyz: await go([0, { name: 'XYZ' }, 72, 792, 1.5]),
      }
      const wants = {
        fitH: { scale: firstFit('page-width', rows.fitH.w, rows.fitH.h, false), zoom: 'page-width' },
        fit: { scale: firstFit('page-fit', rows.fit.w, rows.fit.h, false), zoom: 'page-fit' },
        xyz: { scale: 1.5, zoom: 1.5 },
      }
      const wrong = Object.entries(rows).filter(
        ([k, r]) =>
          r.from !== 2 || r.to !== 1 || !(Math.abs(r.scale - wants[k].scale) < 1e-9) || r.zoom !== wants[k].zoom,
      )
      assert(!wrong.length, `${wrong.map(([k]) => k).join(', ')} ${JSON.stringify({ rows, wants })}`)
      assert(!errors.length, errors.join('; '))
      return Object.fromEntries(Object.entries(rows).map(([k, r]) => [k, [+r.scale.toFixed(4), r.zoom]]))
    } finally {
      await context.close()
    }
  },
)

await check(
  `fit: a FitH destination that names no top, followed on the left pane, keeps the top PDF.js holds for it, its location as it stood before the zoom: from the paper's end at twice the size, where the page fit takes the scroll back (s7-long, ${browserName})`,
  async () => {
    const { page, context, errors } = await newPage({ viewport: { width: 1100, height: 700 } })
    try {
      await page.evaluate((u) => window.__h.open(u), indexOf['s7-long'].original)
      await waitFor(page, () => window.__h.marks.some((m) => m.what === 'drawn' && m.side === 'left' && m.page === 1))
      await page.evaluate(() => window.__h.panes.zoomTo(2))
      await page.waitForTimeout(400)
      await page.evaluate(() => {
        const c = window.__h.panes.containerOf('left')
        c.scrollTop = c.scrollHeight
      })
      await page.waitForTimeout(400)
      const where = () =>
        page.evaluate(() => {
          const l = window.__h.panes.leftViewer._location
          return l && { page: l.pageNumber, top: l.top, scale: window.__h.panes.scale, zoom: window.__h.panes.zoom }
        })
      const before = await where()
      await page.evaluate(() =>
        window.__h.panes.goTo(
          { page: 1, dest: [0, { name: 'FitH' }, null] },
          { side: 'left', keyboard: false, room: 0 },
        ),
      )
      await page.waitForTimeout(400)
      const after = await where()
      const out = { before, after }
      assert(before && before.page > 20, `not at the paper's end ${JSON.stringify(out)}`)
      // (within a CSS pixel at the scale landed, in PDF units: WebKit's scroll holds whole pixels, 1.2 pt at 0.625)
      assert(
        after?.page === 1 &&
          Math.abs(after.top - before.top) <= 72 / 96 / after.scale + 1e-6 &&
          after.zoom === 'page-width',
        `not at the top kept ${JSON.stringify(out)}`,
      )
      assert(!errors.length, errors.join('; '))
      return out
    } finally {
      await context.close()
    }
  },
)

/** how many pixel columns at each edge of a pane's band show no paper (no white pixel: the pane's ground where the view holds
 *  nothing), from a screenshot of the band */
async function blankEdges(page, box) {
  const clip = { x: box.left, y: box.top + 80, width: box.width, height: 160 }
  const buf = await page.screenshot({ clip })
  return page.evaluate(async (b64) => {
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))
    const bmp = await createImageBitmap(new Blob([bytes], { type: 'image/png' }))
    const c = new OffscreenCanvas(bmp.width, bmp.height)
    const x = c.getContext('2d')
    x.drawImage(bmp, 0, 0)
    const d = x.getImageData(0, 0, bmp.width, bmp.height).data
    const paper = (col) => {
      for (let r = 0; r < bmp.height; r++) {
        const p = (r * bmp.width + col) * 4
        if (0.2126 * d[p] + 0.7152 * d[p + 1] + 0.0722 * d[p + 2] >= 252) return true
      }
      return false
    }
    let left = 0,
      right = 0
    while (left < bmp.width && !paper(left)) left++
    while (right < bmp.width && !paper(bmp.width - 1 - right)) right++
    const k = devicePixelRatio
    return { left: Math.round(left / k), right: Math.round(right / k) }
  }, buf.toString('base64'))
}

if (browserName === 'chromium') {
  await check(
    "fit: a two-finger pan keeps the text's fit chosen and its scale, as it keeps the page's (Chromium's own touches)",
    async () => {
      const { page, context, errors } = await chromeLaid('s1-columns', {}, FIT_PHONE)
      const cdp = await context.newCDPSession(page)
      try {
        await waitFor(page, () => window.__c.reader.probe()['at.text'] != null)
        await page.evaluate(() => window.__c.controller.setDisplay('translation'))
        await page.waitForTimeout(700)
        const v0 = await fitView(page)
        // (two fingers 120 px apart carried 80 px up together: a pan, no spread)
        await fingers(page, cdp, pinchSteps(196, 420, 120, 120, 10, 0, -80))
        await page.waitForTimeout(800)
        const v1 = await fitView(page)
        const out = { before: [v0.scale, v0.zoom], after: [v1.scale, v1.zoom], vv: v1.vv }
        assert(v0.zoom === 'text-width' && v1.zoom === 'text-width', `the fit not kept ${JSON.stringify(out)}`)
        assert(v1.scale === v0.scale && v1.vv === 1, `zoomed ${JSON.stringify(out)}`)
        assert(!errors.length, errors.join('; '))
        return out
      } finally {
        await context.close()
      }
    },
  )

  // (a reading, not a gate: the pane's edges while a double tap's motion runs. The preview scales what the view held as the
  // motion began (growing, the scroller, §6.8): where the view it lands on reaches past that, the strip is the pane's ground
  // until the commit, as two fingers carrying the preview leave one (the review of #724, kept for a round of its own))
  await check(
    "tap: the pane's edges while a double tap's motion runs from the text's fit to a column, and after it lands (s1-columns; a reading)",
    async () => {
      const { page, context, errors } = await chromeLaid('s1-columns', {}, FIT_PHONE)
      const cdp = await context.newCDPSession(page)
      try {
        await waitFor(page, () => window.__c.reader.probe()['at.text'] != null)
        await page.evaluate(() => window.__c.controller.setDisplay('translation'))
        await page.waitForTimeout(800)
        const pageW = textOf('s1-columns').pageW
        const v = await fitView(page)
        const k = v.page.width / pageW
        const [x, y] = [v.page.left + 150 * k, v.page.top + (v.page.height / k - 572) * k]
        const before = await blankEdges(page, v.pane)
        await doubleTap(page, cdp, x, y)
        const t0 = Date.now()
        const during = await blankEdges(page, v.pane)
        const ms = Date.now() - t0
        await page.waitForTimeout(900)
        const after = await blankEdges(page, v.pane)
        assert(!errors.length, errors.join('; '))
        return { from: +v.scale.toFixed(4), to: await scaleOf(page), before, during, shotMs: ms, after }
      } finally {
        await context.close()
      }
    },
  )

  if (browserName === 'chromium')
    await check(
      "tap: a double tap whose first tap's element is replaced between its finger's down and up still fits the column (s1-columns, Chromium's own touches)",
      async () => {
        const { page, context, errors } = await chromeLaid('s1-columns', {}, FIT_PHONE)
        const cdp = await context.newCDPSession(page)
        try {
          await waitFor(page, () => window.__c.reader.probe()['at.text'] != null)
          await page.waitForTimeout(400)
          const t = textOf('s1-columns')
          const v0 = await fitView(page)
          const k = v0.page.width / t.pageW
          const [x, y] = [v0.page.left + 150 * k, v0.page.top + (v0.page.height / k - 572) * k]
          const s0 = v0.scale
          const target = await markTarget(page, x, y)
          assert(target?.page, `no page's element under the finger ${JSON.stringify(target)}`)
          const send = (type, touchPoints) => cdp.send('Input.dispatchTouchEvent', { type, touchPoints })
          await send('touchStart', [{ x, y, id: 1 }])
          await page.waitForTimeout(20)
          await actOn(page, 'copied')
          await page.waitForTimeout(20)
          await send('touchEnd', [])
          await page.waitForTimeout(120)
          await send('touchStart', [{ x, y, id: 2 }])
          await page.waitForTimeout(40)
          await send('touchEnd', [])
          await page.waitForTimeout(900)
          const v = await fitView(page)
          const out = { target, s0, s1: v.scale, zoom: v.zoom }
          assert(v.scale > s0 + 0.01, `the double tap lost ${JSON.stringify(out)}`)
          assert(!errors.length, errors.join('; '))
          return out
        } finally {
          await context.close()
        }
      },
    )
}

// (a reading, not a gate: the open's cost on a coarse pointer against a fine one's at the same width, today's fit: ms from the
// open to page 1 drawn on the right, how many times page 1 is drawn there, and when the head and the first page's part were read
// against the first lay; at 1x and 4x CPU)
if (browserName === 'chromium')
  for (const rate of [1, 4])
    await check(
      `fit: the open's cost on a coarse pointer and a fine one at 393 px, at ${rate}x CPU (s1-columns; a reading)`,
      async () => {
        const out = {}
        for (const [k, touch] of [
          ['fine', false],
          ['coarse', true],
        ]) {
          const { page, context, errors } = await newPage({ ...FIT_PHONE, touch, path: 'chrome.html' })
          try {
            const cdp = await context.newCDPSession(page)
            await cdp.send('Emulation.setCPUThrottlingRate', { rate })
            await page.evaluate(() => {
              window.__drawn = []
              // (each canvas page 1 of the right is drawn in: a page view draws into a canvas of its own, put in place once
              // drawn, alone or in an element of its own)
              new MutationObserver((list) => {
                for (const m of list)
                  for (const n of m.addedNodes)
                    for (const cv of n.nodeName === 'CANVAS' ? [n] : [...(n.querySelectorAll?.('canvas') ?? [])])
                      if (cv.closest('#right .page[data-page-number="1"]'))
                        window.__drawn.push({ at: Math.round(performance.now()), width: cv.width })
              }).observe(document.body, { subtree: true, childList: true })
              // (what page 1 of the right shows each frame: when it is laid out first, and the skeleton's last frame)
              window.__shown = { laid: null, skeleton: null }
              const look = () => {
                const p = document.querySelector('#right .page[data-page-number="1"]')
                if (p && window.__shown.laid === null) window.__shown.laid = Math.round(performance.now())
                if (p?.querySelector('.axt-sk')) window.__shown.skeleton = Math.round(performance.now())
                if (performance.now() < 20_000) requestAnimationFrame(look)
              }
              requestAnimationFrame(look)
            })
            const t0 = await page.evaluate(() => performance.now())
            await page.evaluate(() => window.__c.open('s1-columns'))
            await waitFor(page, () => (window.__c.reader?.probe().laidPages ?? 0) > 0, null, 40_000)
            await page.waitForTimeout(1500)
            await cdp.send('Emulation.setCPUThrottlingRate', { rate: 1 })
            const p = await page.evaluate(() => window.__c.reader.probe())
            const drawn = await page.evaluate(() => window.__drawn)
            const shown = await page.evaluate(() => window.__shown)
            const open = p['at.open']
            const since = (v) => (v === null || v === undefined ? null : Math.round(v - t0))
            out[k] = {
              scale: +(await scaleOf(page)).toFixed(4),
              page1Drawn: drawn.length,
              widths: drawn.map((d) => d.width),
              // (ms from the open's call: page 1's slot laid out, its skeleton's last frame, its first canvas)
              slotLaid: since(shown.laid),
              skeletonTill: since(shown.skeleton),
              firstDrawnMs: since(drawn[0]?.at),
              // (the reader's moments, ms from its own open)
              originalOpen: p['at.originalOpen'] ?? null,
              leftDrawn: p['at.leftDrawn'] ?? null,
              rightDrawn: p['at.rightDrawn'] ?? null,
              code: p['at.code'] ?? null,
              head: p['at.head'] ?? null,
              text: p['at.text'] ?? null,
              firstLaid: p['at.firstLaid'] ?? null,
              sinceOpen: Math.round(open - t0),
            }
            assert(!errors.length, errors.join('; '))
          } finally {
            await context.close()
          }
        }
        return out
      },
    )

await check(
  `pill: the page's field as wide as its digits at a phone's width, pages 9, 10, 18, 100, 188 and 1000 of 1200 and a draft of four, no digit outside its box, the pill one width within a count of digits (${browserName})`,
  async () => {
    // (a phone's width under a mouse: under a finger the field is not drawn, the page read out, §6.4)
    const { page, context, errors } = await chromeLaid('s5-links', {}, { ...PHONE, touch: false })
    try {
      const read = () =>
        page.evaluate(() => {
          const pill = document.querySelector('.pane[data-side="right"] .pill')
          const i = pill.querySelector('input'),
            cs = getComputedStyle(i)
          const s = document.createElement('span')
          s.textContent = i.value
          s.style.cssText = 'position:absolute;white-space:pre;visibility:hidden'
          for (const k of [
            'fontFamily',
            'fontSize',
            'fontWeight',
            'fontStyle',
            'fontStretch',
            'fontVariantNumeric',
            'letterSpacing',
          ])
            s.style[k] = cs[k]
          document.body.append(s)
          const digits = s.getBoundingClientRect().width
          s.remove()
          // (in the field's own frame, before any transform: a touch screen's field is set at 16 px and scaled, §6.4)
          const px = (v) => Number.parseFloat(v) || 0
          const content =
            px(cs.width) - px(cs.paddingLeft) - px(cs.paddingRight) - px(cs.borderLeftWidth) - px(cs.borderRightWidth)
          const of = pill.querySelector('.of')
          return {
            value: i.value,
            content: +content.toFixed(2),
            digits: +digits.toFixed(2),
            over: i.scrollWidth - i.clientWidth,
            of: of.scrollWidth - of.clientWidth,
            pill: +pill.getBoundingClientRect().width.toFixed(2),
          }
        })
      const rows = []
      for (const n of [9, 10, 18, 100, 188, 1000]) {
        await page.evaluate((n) => window.__c.emit({ type: 'page', side: 'right', page: n, pages: 1200 }), n)
        await page.waitForTimeout(100)
        rows.push(await read())
      }
      // (a draft of four digits typed into the field)
      await page.focus('.pane[data-side="right"] .pill input')
      await page.keyboard.type('1188')
      await page.waitForTimeout(100)
      const draft = await read()
      await page.keyboard.press('Escape')
      // (the digits' advance in the field's own face against its content box; the scroll width beside it is read, not judged:
      // WebKit's text field adds 2 px of the caret's room to it, its digits drawn whole where they fit, as a span draws them)
      const cut = [...rows, draft].filter((x) => x.digits > x.content + 0.01 || x.of > 0)
      const by = Object.fromEntries(rows.map((x) => [x.value, x.pill]))
      const out = { rows, draft }
      assert(draft.value === '1188', `the draft ${JSON.stringify(draft)}`)
      assert(!cut.length, `digits outside the field ${JSON.stringify(cut)}`)
      assert(
        by['10'] === by['18'] && by['100'] === by['188'],
        `the pill's width moved within a count ${JSON.stringify(by)}`,
      )
      assert(!errors.length, errors.join('; '))
      return out
    } finally {
      await context.close()
    }
  },
)

// ---------------------------------------------------------------- a phone's chrome (the phone review's plain defects, §5, §6)
/** the one-line test of an element's text: the tops of the line boxes its text nodes' ranges give (its icons apart), one value
 *  where one line */
const linesOf = (page, sel) =>
  page.evaluate((sel) => {
    const el = document.querySelector(sel)
    if (!el) return null
    const tops = new Set()
    const walk = document.createTreeWalker(el, NodeFilter.SHOW_TEXT)
    for (let n = walk.nextNode(); n; n = walk.nextNode()) {
      if (!n.textContent.trim()) continue
      const r = document.createRange()
      r.selectNodeContents(n)
      for (const b of r.getClientRects()) if (b.width > 0) tops.add(Math.round(b.top))
    }
    return tops.size
  }, sel)

await check(
  `pill: one line with the way back joined, at 360, 393 and 412 px, for counts of 2, 3 and 4 digits (${browserName})`,
  async () => {
    const rows = [],
      wrong = []
    for (const width of [360, 393, 412]) {
      const { page, context, errors } = await chromeLaid(
        's5-links',
        { ui: 'zh-CN' },
        { ...PHONE, viewport: { width, height: 800 } },
      )
      try {
        // (a page typed is a jump: the way back joins the pill of the one pane shown)
        await page.evaluate(() => window.__c.reader.do({ do: 'page', side: 'right', page: 3, jump: true }))
        await waitFor(page, () => !!document.querySelector('.pane[data-side="right"] .pill .back'))
        for (const [n, total] of [
          [10, 15],
          [100, 163],
          [1000, 1200],
        ]) {
          await page.evaluate(
            ([n, total]) => window.__c.emit({ type: 'page', side: 'right', page: n, pages: total }),
            [n, total],
          )
          await page.waitForTimeout(150)
          const pill = '.pane[data-side="right"] .pill'
          const r = {
            width,
            n,
            total,
            back: await linesOf(page, `${pill} .back`),
            of: await linesOf(page, `${pill} .of`),
            ...(await page.evaluate((sel) => {
              const p = document.querySelector(sel)
              const b = p.getBoundingClientRect()
              return { pill: +b.width.toFixed(1), height: +b.height.toFixed(1), over: p.scrollWidth - p.clientWidth }
            }, pill)),
          }
          rows.push(r)
          if (r.back !== 1 || r.of !== 1 || r.height > 30.5 || r.over > 0) wrong.push(r)
        }
        assert(!errors.length, errors.join('; '))
      } finally {
        await context.close()
      }
    }
    assert(!wrong.length, `the pill on two lines ${JSON.stringify(wrong)}`)
    return rows.map((r) => `${r.width}:${r.n}/${r.total}=${r.pill}px`)
  },
)

/** a field of the chrome as drawn: its computed size, its surface's box (the box its fill is drawn in, transforms read) and the
 *  box of its ink (its digits' or its placeholder's), from a screenshot of the surface less 1 px, the caret hidden */
async function fieldDrawn(page, sel, surfaceSel) {
  // (the pill shown as a scroll shows it, for its screenshot)
  await page.addStyleTag({
    content: `${sel} { caret-color: transparent !important; } .pill { opacity: 1 !important; transition: none !important; }`,
  })
  const m = await page.evaluate(
    ([sel, surfaceSel]) => {
      const i = document.querySelector(sel)
      const s = i.closest(surfaceSel) ?? i
      const b = s.getBoundingClientRect()
      return {
        size: Number.parseFloat(getComputedStyle(i).fontSize),
        surface: { x: b.left, y: b.top, w: b.width, h: b.height },
      }
    },
    [sel, surfaceSel],
  )
  const clip = { x: m.surface.x + 1, y: m.surface.y + 1, width: m.surface.w - 2, height: m.surface.h - 2 }
  const buf = await page.screenshot({ clip })
  const ink = await page.evaluate(async (b64) => {
    const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))
    const bmp = await createImageBitmap(new Blob([bytes], { type: 'image/png' }))
    const c = new OffscreenCanvas(bmp.width, bmp.height)
    const x = c.getContext('2d')
    x.drawImage(bmp, 0, 0)
    const d = x.getImageData(0, 0, bmp.width, bmp.height).data
    let x0 = Infinity,
      y0 = Infinity,
      x1 = -1,
      y1 = -1
    for (let p = 0; p < d.length; p += 4)
      if (0.2126 * d[p] + 0.7152 * d[p + 1] + 0.0722 * d[p + 2] < 150) {
        const px = (p / 4) % bmp.width,
          py = Math.floor(p / 4 / bmp.width)
        x0 = Math.min(x0, px)
        y0 = Math.min(y0, py)
        x1 = Math.max(x1, px)
        y1 = Math.max(y1, py)
      }
    return x1 < 0 ? null : { x0, y0, x1, y1, scale: bmp.width }
  }, buf.toString('base64'))
  const k = ink ? ink.scale / clip.width : 1
  const r = (v) => +v.toFixed(2)
  return {
    size: m.size,
    surface: { x: r(m.surface.x), y: r(m.surface.y), w: r(m.surface.w), h: r(m.surface.h) },
    ink: ink && {
      x: r(clip.x + ink.x0 / k),
      y: r(clip.y + ink.y0 / k),
      w: r((ink.x1 - ink.x0 + 1) / k),
      h: r((ink.y1 - ink.y0 + 1) / k),
    },
  }
}

if (browserName !== 'firefox')
  await check(
    `fields: on a touch screen no field of the reader is set under 16 px (iOS Safari zooms the page for one that takes the focus): the page's field is not drawn there (the page read out, §6.4), and the language list's search, in its sheet, is drawn as on a mouse's screen, its surface's height within 0.5 px and its ink within 1 of its surface's start (${browserName})`,
    async () => {
      const out = {}
      for (const [name, o] of [
        ['mouse', { ...PHONE, touch: false }],
        ['touch', PHONE],
      ]) {
        const { page, context, errors } = await chromeLaid('s5-links', { ui: 'zh-CN' }, o)
        try {
          await page.evaluate(() => window.__c.emit({ type: 'page', side: 'right', page: 10, pages: 15 }))
          await page.waitForTimeout(150)
          // (the page's field: drawn under a mouse, not under a finger)
          const drawn = await page.evaluate(
            () => getComputedStyle(document.querySelector('.pane[data-side="right"] .pill input')).display !== 'none',
          )
          const field = drawn ? await fieldDrawn(page, '.pane[data-side="right"] .pill input', '.field') : null
          // (the language list's search, where it stands on a phone: in the reading options, below 900 px; each opened as its
          // screen's pointer opens it)
          const press = (sel) => (o.touch ? page.tap(sel) : page.click(sel))
          await press(`button[aria-label="${await page.evaluate(() => window.__c.words('zh-CN').options)}"]`)
          await page.waitForTimeout(300)
          await press('#pop-options .row.narrow-only button')
          await page.waitForTimeout(400)
          const search = await fieldDrawn(page, '#pop-options-language .search', '.search-field')
          out[name] = { field, search }
          assert(!errors.length, errors.join('; '))
        } finally {
          await context.close()
        }
      }
      // (the surface's height within 0.5 px; the ink within 1 px of the surface's start: a face's own spacing at 16 px against its
      // 13, scaled, measured 0.57 px over the search's placeholder in WebKit. The sheet is the window's width, the popover
      // its own: the surface's place and width are the menu's, not the field's)
      const inSurface = (f) => f.ink && { x: f.ink.x - f.surface.x, y: f.ink.y - f.surface.y, w: f.ink.w, h: f.ink.h }
      const near = (a, b, d) => a && b && Object.keys(a).every((k) => Math.abs(a[k] - b[k]) <= d)
      const wrong = []
      if (!out.mouse.field || out.touch.field)
        wrong.push(`the page's field ${out.touch.field ? 'drawn under a finger' : 'not drawn under a mouse'}`)
      const [t, m] = [out.touch.search, out.mouse.search]
      if (t.size < 16) wrong.push(`the search set at ${t.size} px on a touch screen`)
      if (Math.abs(t.surface.h - m.surface.h) > 0.5) wrong.push("the search's surface's height moved")
      if (!near(inSurface(t), inSurface(m), 1)) wrong.push("the search's ink moved in its surface")
      assert(!wrong.length, `${wrong.join('; ')} ${JSON.stringify(out)}`)
      return out
    },
  )

if (browserName === 'chromium') {
  await check(
    "indicator: a finger's drag on the scroll indicator's thumb moves the pane by the drag, never cancelled (Chromium's own touches)",
    async () => {
      const { page, context, errors, cdp } = await touchLaid('s5-links', PHONE, 1)
      try {
        // (shown: the pane scrolled a little by the reader's own input, a wheel, as a finger's scroll shows it; a scroll by script
        // leaves it hidden through the opening fit's zoom, and under a finger a hidden thumb takes no touch, §6.5)
        await page.mouse.move(195, 450)
        await page.mouse.wheel(0, 40)
        await page.waitForTimeout(150)
        const t = await page.evaluate(() => {
          const i = document.querySelector('.pane[data-side="right"] .indicator')
          const thumb = i.querySelector('i').getBoundingClientRect(),
            track = i.getBoundingClientRect()
          const c = document.getElementById('right')
          window.__ind = []
          for (const type of ['pointerdown', 'pointermove', 'pointerup', 'pointercancel'])
            i.addEventListener(type, (e) => window.__ind.push(e.type), { passive: true })
          return {
            x: thumb.left + thumb.width / 2,
            y: thumb.top + thumb.height / 2,
            thumb: thumb.height,
            track: track.height,
            range: c.scrollHeight - c.clientHeight,
            top: c.scrollTop,
            action: getComputedStyle(i).touchAction,
          }
        })
        const drag = 200
        await fingers(
          page,
          cdp,
          Array.from({ length: 11 }, (_, k) => [[t.x, t.y + (drag * k) / 10]]),
        )
        await page.waitForTimeout(300)
        const after = await page.evaluate(() => ({
          top: document.getElementById('right').scrollTop,
          events: window.__ind,
        }))
        const want = (drag * t.range) / (t.track - t.thumb)
        const out = {
          action: t.action,
          moved: Math.round(after.top - t.top),
          want: Math.round(want),
          cancelled: after.events.includes('pointercancel'),
          moves: after.events.filter((e) => e === 'pointermove').length,
        }
        assert(
          !out.cancelled && Math.abs(out.moved - want) <= Math.max(4, want * 0.03),
          `the drag ${JSON.stringify(out)}`,
        )
        assert(!errors.length, errors.join('; '))
        return out
      } finally {
        await context.close()
      }
    },
  )

  await check('bar: no divider is left in the trail below 500 px; the dividers above it stand as before', async () => {
    const rows = {}
    for (const width of [360, 393, 412, 499, 500, 700, 900, 1200]) {
      const { page, context, errors } = await chromeLaid('s5-links', {}, { viewport: { width, height: 800 } })
      try {
        rows[width] = await page.evaluate(
          () =>
            [...document.querySelectorAll('header.bar [data-zone="trail"] > .divider')].filter(
              (d) => getComputedStyle(d).display !== 'none' && d.getBoundingClientRect().height > 0,
            ).length,
        )
        assert(!errors.length, errors.join('; '))
      } finally {
        await context.close()
      }
    }
    const wrong = Object.entries(rows).filter(([w, n]) => (Number(w) < 500 ? n !== 0 : n === 0))
    assert(!wrong.length, `dividers ${JSON.stringify(rows)}`)
    return rows
  })

  await check(
    'options: a language picked in the reading options (below 900 px) closes the options with its list',
    async () => {
      const { page, context, errors } = await chromeLaid(
        's5-links',
        { ui: 'zh-CN', languages: true },
        { viewport: { width: 393, height: 800 } },
      )
      try {
        await page.click(`button[aria-label="${await page.evaluate(() => window.__c.words('zh-CN').options)}"]`)
        await page.waitForTimeout(300)
        await page.click('#pop-options .row.narrow-only button')
        await page.waitForTimeout(400)
        const before = await page.evaluate(() => ({
          options: document.getElementById('pop-options').matches(':popover-open'),
          list: document.getElementById('pop-options-language').matches(':popover-open'),
        }))
        const pick = await page.evaluate(() => {
          const o = document.querySelector('#pop-options-language [role="option"]:not([aria-selected="true"])')
          return o?.id ?? null
        })
        assert(before.options && before.list && pick, `not opened ${JSON.stringify({ before, pick })}`)
        await page.click(`[id="${pick}"]`)
        await page.waitForTimeout(400)
        const after = await page.evaluate(() => ({
          options: document.getElementById('pop-options').matches(':popover-open'),
          list: document.getElementById('pop-options-language').matches(':popover-open'),
          target: window.__c.reader.state().prefs.target,
        }))
        const out = { before, after }
        assert(after.target !== 'de' && !after.list && !after.options, `the options stayed open ${JSON.stringify(out)}`)
        assert(!errors.length, errors.join('; '))
        return out
      } finally {
        await context.close()
      }
    },
  )
}

// ---------------------------------------------------------------- the reader under a finger (§5, §6.1-§6.5, §6.7)
// What a finger meets, where the primary pointer is coarse: the bar it holds, the menus as one sheet at the thumb, every target
// 44 px, the page read out and travelled by the indicator's handle; and the same widths under a mouse, as they were. Each row
// in the engine's own phone: WebKit an iPhone's descriptor, Chromium a Pixel's (their viewport's height, their scale, a touch
// screen); Firefox, which has no mobile emulation, a window of the iPhone's size with a touch screen, its primary pointer
// coarse (probed 2026-11-30). A host's parts as the website's: its slots, its narrow rule (`shown`: side by side greyed)
const FINGER = { webkit: 'iPhone 15', chromium: 'Pixel 7' }[browserName] ?? 'iPhone 15'
/** the engine's phone at `width`, a finger's (`touch`) or a mouse's */
const fingerAt = (width, touch = true) => {
  const d = pw.devices[FINGER]
  return { viewport: { width, height: d.viewport.height }, dpr: d.deviceScaleFactor, touch }
}
const FINGER_WIDTHS = [360, 393, 412]
/** the website's parts in the harness's host page: its slots, its narrow rule, its words, the host's languages */
const SITE_PARTS = { slots: true, narrow: 'shown', ui: 'zh-CN', languages: true }
/** the website's short link to arXiv out of the bar below 500 px, as its own lane moves it into the reading options (the
 *  owner's third removal of 2026-11-30, the website's slot): stood in by a style of the row's own, the host page's slots
 *  being every check's */
const asTheSite = (page) =>
  page.addStyleTag({ content: '@media (width < 500px) { [data-host="short"] { display: none; } }' })
/** the bar as drawn: every control shown in it (a link, a button, a radio), by its name, its box and its hit area as the
 *  browser hits it (elementFromPoint over its box and `reach` px round it), the zoom's controls drawn and the switch's segments */
const barDrawn = (page, reach = 24) =>
  page.evaluate((reach) => {
    const drawn = (el) => {
      const r = el.getBoundingClientRect(),
        cs = getComputedStyle(el)
      return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && Number(cs.opacity) > 0
    }
    const nameOf = (el) =>
      el.getAttribute('aria-label') || el.dataset.host || el.textContent.trim().slice(0, 24) || el.tagName
    const hitOf = (el) => {
      const r = el.getBoundingClientRect()
      let x0 = Infinity,
        y0 = Infinity,
        x1 = -Infinity,
        y1 = -Infinity
      for (let y = Math.floor(r.top - reach); y <= r.bottom + reach; y++)
        for (let x = Math.floor(r.left - reach); x <= r.right + reach; x++) {
          if (x < 0 || y < 0 || x >= innerWidth || y >= innerHeight) continue
          const h = document.elementFromPoint(x + 0.5, y + 0.5)
          if (h && (h === el || el.contains(h))) {
            x0 = Math.min(x0, x)
            y0 = Math.min(y0, y)
            x1 = Math.max(x1, x + 1)
            y1 = Math.max(y1, y + 1)
          }
        }
      return x1 > x0 ? [x0, y0, x1 - x0, y1 - y0] : null
    }
    const bar = document.querySelector('header.bar')
    const controls = [...bar.querySelectorAll('a[href], button, [role="radio"]')].filter(drawn)
    return {
      width: innerWidth,
      controls: controls.map((el) => {
        const r = el.getBoundingClientRect()
        return {
          name: nameOf(el),
          box: [r.left, r.top, r.width, r.height].map((v) => Math.round(v * 10) / 10),
          hit: hitOf(el),
          disabled: el.getAttribute('aria-disabled') === 'true',
        }
      }),
      zoom: [...bar.querySelectorAll('[data-zoom] > *')].filter(drawn).length,
      segments: [...bar.querySelectorAll('.seg.display [role="radio"]')]
        .filter(drawn)
        .map((el) => [el.getAttribute('aria-label'), el.getAttribute('aria-disabled') === 'true']),
      dividers: [...bar.querySelectorAll('.divider')].filter(drawn).length,
      over: bar.scrollWidth - bar.clientWidth,
    }
  }, reach)

await check(
  `finger: the bar on a coarse pointer at 360, 393 and 412 px holds the way home, the contents, a host's slots, the switch of the displays the window shows (two, the greyed one not drawn) and the options; no zoom value, no divider (${browserName})`,
  async () => {
    const rows = {},
      wrong = []
    for (const width of FINGER_WIDTHS) {
      const { page, context, errors } = await chromeLaid('s5-links', SITE_PARTS, fingerAt(width))
      try {
        const coarse = await page.evaluate(() => matchMedia('(pointer: coarse)').matches)
        await asTheSite(page)
        const b = await barDrawn(page)
        const words = await page.evaluate(() => window.__c.words('zh-CN'))
        rows[width] = {
          coarse,
          names: b.controls.map((c) => c.name),
          zoom: b.zoom,
          segments: b.segments,
          dividers: b.dividers,
        }
        if (!coarse) wrong.push(`${width}: not a coarse pointer`)
        if (b.zoom) wrong.push(`${width}: the zoom drawn (${b.zoom})`)
        if (b.dividers) wrong.push(`${width}: a divider drawn`)
        if (
          JSON.stringify(b.segments) !==
          JSON.stringify([
            [words.original, false],
            [words.translation, false],
          ])
        )
          wrong.push(`${width}: the switch's segments ${JSON.stringify(b.segments)}`)
        for (const want of ['Home', words.contents, words.options])
          if (!b.controls.some((c) => c.name === want)) wrong.push(`${width}: ${want} not drawn`)
        assert(!errors.length, errors.join('; '))
      } finally {
        await context.close()
      }
    }
    assert(!wrong.length, `${wrong.join('; ')} ${JSON.stringify(rows)}`)
    return rows
  },
)

await check(
  `finger: the bar on a fine pointer at 360, 393 and 412 px is today's: the zoom's value drawn, the switch's three segments with side by side greyed among them (${browserName})`,
  async () => {
    const rows = {},
      wrong = []
    for (const width of FINGER_WIDTHS) {
      const { page, context, errors } = await chromeLaid('s5-links', SITE_PARTS, fingerAt(width, false))
      try {
        const coarse = await page.evaluate(() => matchMedia('(pointer: coarse)').matches)
        const b = await barDrawn(page)
        const words = await page.evaluate(() => window.__c.words('zh-CN'))
        // (every control's box and hit area, logged: the line's own before and after are compared by them)
        rows[width] = {
          zoom: b.zoom,
          segments: b.segments,
          controls: b.controls.map((c) => `${c.name} ${c.box.join(',')} hit ${c.hit?.join(',')}`),
        }
        if (coarse) wrong.push(`${width}: a coarse pointer`)
        if (b.zoom !== 1) wrong.push(`${width}: the zoom's value not drawn alone (${b.zoom})`)
        const want = [
          [words.original, false],
          [words.bilingual, true],
          [words.translation, false],
        ]
        if (JSON.stringify(b.segments) !== JSON.stringify(want))
          wrong.push(`${width}: the switch's segments ${JSON.stringify(b.segments)}`)
        assert(!errors.length, errors.join('; '))
      } finally {
        await context.close()
      }
    }
    assert(!wrong.length, `${wrong.join('; ')} ${JSON.stringify(rows)}`)
    return rows
  },
)

/** the menus open as sheets, and each one's place: its element, whether it is modal, its box against the window */
const sheetsOf = (page) =>
  page.evaluate(() =>
    [...document.querySelectorAll('.pop')]
      .filter((p) => p.matches('[open], :popover-open'))
      .map((p) => {
        const r = p.getBoundingClientRect()
        return {
          id: p.id,
          tag: p.tagName.toLowerCase(),
          modal: p.matches(':modal'),
          box: [r.left, r.top, r.width, r.height].map(Math.round),
          window: [innerWidth, innerHeight],
        }
      }),
  )
/** the options' button, by its name in the interface's words */
const optionsButton = async (page) =>
  `header.bar button[aria-label="${await page.evaluate(() => window.__c.words('zh-CN').options)}"]`

/** the targets in a surface: its rows' heights (a row of the menus, `.row`, shown) and every control in it (a button, a
 *  radio, a link; a switch's row, which is its target, apart; a host's own controls apart, its own to size), each with its box
 *  and its hit area as the browser hits it */
const targetsIn = (page, scope, reach = 24) =>
  page.evaluate(
    ([scope, reach]) => {
      const root = document.querySelector(scope)
      const drawn = (el) => {
        const r = el.getBoundingClientRect(),
          cs = getComputedStyle(el)
        return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && Number(cs.opacity) > 0
      }
      const hitOf = (el) => {
        const r = el.getBoundingClientRect()
        let x0 = Infinity,
          y0 = Infinity,
          x1 = -Infinity,
          y1 = -Infinity
        for (let y = Math.floor(r.top - reach); y <= r.bottom + reach; y++)
          for (let x = Math.floor(r.left - reach); x <= r.right + reach; x++) {
            if (x < 0 || y < 0 || x >= innerWidth || y >= innerHeight) continue
            const h = document.elementFromPoint(x + 0.5, y + 0.5)
            if (h && (h === el || el.contains(h))) {
              x0 = Math.min(x0, x)
              y0 = Math.min(y0, y)
              x1 = Math.max(x1, x + 1)
              y1 = Math.max(y1, y + 1)
            }
          }
        return x1 > x0 ? [x0, y0, x1 - x0, y1 - y0] : null
      }
      const controls = [...root.querySelectorAll('a[href], button, [role="radio"]')].filter(
        (el) => drawn(el) && !el.matches('.switch, [data-host], [data-host] *'),
      )
      return {
        rows: [...root.querySelectorAll('.row')]
          .filter((el) => drawn(el) && !el.closest('[data-host]'))
          .map((el) => Math.round(el.getBoundingClientRect().height * 10) / 10),
        controls: controls.map((el) => {
          const r = el.getBoundingClientRect()
          return {
            name: el.getAttribute('aria-label') || el.textContent.trim().slice(0, 24) || el.tagName,
            box: [r.left, r.top, r.width, r.height].map((v) => Math.round(v * 10) / 10),
            hit: hitOf(el),
          }
        }),
      }
    },
    [scope, reach],
  )
/** what is under 44 x 44: each control's name and its hit (none: a 44-px target) */
const under44 = (controls, allow = {}) =>
  controls.filter((c) => !c.hit || c.hit[2] < (allow[c.name] ?? 44) || c.hit[3] < 44)

await check(
  `finger: the reading options open at the thumb as one sheet (a modal dialog at the window's foot, its width); a tap on its backdrop over a link closes it and opens nothing (${browserName})`,
  async () => {
    const { page, context, errors } = await chromeLaid('s5-links', SITE_PARTS, fingerAt(393))
    try {
      // (a link of the page put 40 px under the bar, above where the sheet will stand)
      const sel = pvSel('right', 'figure.1')
      await waitFor(page, (s) => !!document.querySelector(s), sel)
      await page.evaluate((s) => {
        const pane = document.getElementById('right')
        const bar = document.querySelector('header.bar').getBoundingClientRect().bottom
        pane.scrollTop += document.querySelector(s).getBoundingClientRect().top - (bar + 40)
      }, sel)
      await page.waitForTimeout(600)
      const at = await page.evaluate((s) => {
        const r = document.querySelector(s).getBoundingClientRect()
        return { x: r.left + r.width / 2, y: r.top + r.height / 2 }
      }, sel)
      const before = await page.evaluate(() => ({
        n: history.state?.axt?.n ?? 0,
        page: window.__c.controller.getState().sides.right.page,
      }))
      await page.locator(await optionsButton(page)).tap()
      await page.waitForTimeout(500)
      const open = await sheetsOf(page)
      const s = open[0]
      assert(
        open.length === 1 &&
          s.id === 'pop-options' &&
          s.tag === 'dialog' &&
          s.modal &&
          s.box[0] === 0 &&
          s.box[2] === s.window[0] &&
          Math.abs(s.box[1] + s.box[3] - s.window[1]) <= 1,
        `not one sheet at the foot ${JSON.stringify(open)}`,
      )
      assert(s.box[1] > at.y + 8, `the link is under the sheet ${JSON.stringify({ at, open })}`)
      // (opened by a tap: the sheet holds the focus itself, no control of it ringed or its tooltip shown)
      const focus = await page.evaluate(() => ({
        sheet: document.activeElement === document.getElementById('pop-options'),
        tips: [...document.querySelectorAll('.tip')].filter((t) => t.matches(':popover-open')).length,
      }))
      assert(focus.sheet && !focus.tips, `the focus on opening ${JSON.stringify(focus)}`)
      await page.touchscreen.tap(at.x, at.y)
      await page.waitForTimeout(800)
      const after = await page.evaluate(() => ({
        open: [...document.querySelectorAll('.pop')].filter((p) => p.matches('[open], :popover-open')).length,
        sheet: !!document.querySelector('dialog.axt-sheet[open]'),
        preview: !!document.querySelector('.axt-pv:not([data-axt-out])'),
        n: history.state?.axt?.n ?? 0,
        page: window.__c.controller.getState().sides.right.page,
      }))
      const out = { at, open, before, after }
      assert(
        !after.open && !after.sheet && !after.preview && after.n === before.n && after.page === before.page,
        `the tap acted on the page ${JSON.stringify(out)}`,
      )
      assert(!errors.length, errors.join('; '))
      return out
    } finally {
      await context.close()
    }
  },
)

await check(
  `finger: a tap on the backdrop of a link's preview sheet, over another citation, closes the sheet and opens nothing, as the menus' sheet (${browserName})`,
  async () => {
    const { page, context, errors } = await chromeLaid('s5-links', SITE_PARTS, fingerAt(393))
    try {
      // (the cite of three numbers put 40 px under the bar, above where a sheet will stand: its first number opens its
      // sheet, its second then lies under the sheet's backdrop)
      const first = pvSel('right', 'cite.a'),
        second = pvSel('right', 'cite.b')
      await waitFor(page, (s) => !!document.querySelector(s), second)
      await page.evaluate((s) => {
        const pane = document.getElementById('right')
        const bar = document.querySelector('header.bar').getBoundingClientRect().bottom
        pane.scrollTop += document.querySelector(s).getBoundingClientRect().top - (bar + 40)
      }, first)
      await page.waitForTimeout(600)
      const centre = (s) =>
        page.evaluate((s) => {
          const r = document.querySelector(s).getBoundingClientRect()
          return { x: r.left + r.width / 2, y: r.top + r.height / 2 }
        }, s)
      const at = { first: await centre(first), second: await centre(second) }
      const state = () =>
        page.evaluate(() => {
          const d = document.querySelector('dialog.axt-sheet[open]')
          return {
            sheet: d?.getAttribute('aria-label') ?? null,
            top: d ? Math.round(d.getBoundingClientRect().top) : null,
            menus: [...document.querySelectorAll('.pop')].filter((p) => p.matches('[open], :popover-open')).length,
            preview: !!document.querySelector('.axt-pv:not([data-axt-out])'),
            n: history.state?.axt?.n ?? 0,
            page: window.__c.controller.getState().sides.right.page,
          }
        })
      await page.touchscreen.tap(at.first.x, at.first.y)
      await page.waitForTimeout(800)
      const opened = await state()
      assert(
        opened.sheet && opened.top > at.second.y + 8,
        `no sheet standing below the second number ${JSON.stringify({ at, opened })}`,
      )
      await page.touchscreen.tap(at.second.x, at.second.y)
      await page.waitForTimeout(800)
      const after = await state()
      const out = { at, opened, after }
      assert(
        !after.sheet && !after.menus && after.n === opened.n && after.page === opened.page,
        `the tap acted on the page ${JSON.stringify(out)}`,
      )
      assert(!errors.length, errors.join('; '))
      return out
    } finally {
      await context.close()
    }
  },
)

await check(
  `finger: the options' language row replaces them with the list, one sheet at a time; a pick closes it, the language changes and the focus is back on the options' button (${browserName})`,
  async () => {
    const { page, context, errors } = await chromeLaid('s5-links', SITE_PARTS, fingerAt(393))
    try {
      const options = await optionsButton(page)
      await page.locator(options).tap()
      await page.waitForTimeout(400)
      await page.locator('#pop-options .row.narrow-only button').tap()
      await page.waitForTimeout(500)
      const list = await sheetsOf(page)
      const pick = await page.evaluate(
        () => document.querySelector('#pop-options-language [role="option"]:not([aria-selected="true"])')?.id ?? null,
      )
      assert(
        list.length === 1 && list[0].id === 'pop-options-language' && list[0].modal && pick,
        `not the list alone ${JSON.stringify({ list, pick })}`,
      )
      await page.locator(`[id="${pick}"]`).tap()
      await page.waitForTimeout(500)
      const after = await page.evaluate(
        (options) => ({
          open: [...document.querySelectorAll('.pop')].filter((p) => p.matches('[open], :popover-open')).length,
          target: window.__c.reader.state().prefs.target,
          focus: document.activeElement === document.querySelector(options),
        }),
        options,
      )
      const out = { list, after }
      assert(!after.open && after.target !== 'de' && after.focus, `${JSON.stringify(out)}`)
      assert(!errors.length, errors.join('; '))
      return out
    } finally {
      await context.close()
    }
  },
)

await check(
  `finger: on a fine pointer the reading options are today's popover under their button, not a sheet, its rows 34 px and its controls as they were (${browserName})`,
  async () => {
    const { page, context, errors } = await chromeLaid('s5-links', SITE_PARTS, fingerAt(393, false))
    try {
      await page.click(await optionsButton(page))
      await page.waitForTimeout(400)
      const open = await sheetsOf(page)
      const targets = await targetsIn(page, '#pop-options')
      const out = {
        open,
        dialogs: await page.evaluate(() => document.querySelectorAll('dialog').length),
        rows: targets.rows,
        controls: targets.controls.map((c) => `${c.name} ${c.box.join(',')} hit ${c.hit?.join(',')}`),
      }
      assert(
        open.length === 1 && open[0].tag === 'div' && !open[0].modal && open[0].box[1] < 60 && !out.dialogs,
        `${JSON.stringify(out)}`,
      )
      assert(
        targets.rows.every((h) => h === 34),
        `the rows ${JSON.stringify(targets.rows)}`,
      )
      assert(!errors.length, errors.join('; '))
      return out
    } finally {
      await context.close()
    }
  },
)

await check(
  `finger: every target of the bar on a coarse pointer at 360, 393 and 412 px, and with a host's short link right after the contents, is 44 x 44 or more, none drawn over another, none outside the window (${browserName})`,
  async () => {
    const rows = {},
      wrong = []
    // (and at 412 px as the website lays its lead where the title is cramped out: its short link right after the contents, the
    // id's dress drawn 4 px into its spacing by its margin)
    for (const [width, short] of [...FINGER_WIDTHS.map((w) => [w, false]), [412, true]]) {
      const { page, context, errors } = await chromeLaid('s5-links', SITE_PARTS, fingerAt(width))
      try {
        if (short) await page.addStyleTag({ content: '[data-zone="lead"] > .paper-title { display: none; }' })
        else await asTheSite(page)
        const b = await barDrawn(page)
        rows[`${width}${short ? '+short' : ''}`] = b.controls.map(
          (c) => `${c.name} ${c.box.join(',')} hit ${c.hit?.join(',')}`,
        )
        for (const c of under44(b.controls))
          wrong.push(`${width}${short ? '+short' : ''}: ${c.name} hit ${JSON.stringify(c.hit)}`)
        for (const c of b.controls)
          if (c.box[0] < 0 || c.box[0] + c.box[2] > width) wrong.push(`${width}: ${c.name} outside ${c.box}`)
        for (const [i, a] of b.controls.entries())
          for (const c of b.controls.slice(i + 1))
            if (
              a.box[0] < c.box[0] + c.box[2] &&
              c.box[0] < a.box[0] + a.box[2] &&
              a.box[1] < c.box[1] + c.box[3] &&
              c.box[1] < a.box[1] + a.box[3]
            )
              wrong.push(`${width}: ${a.name} over ${c.name}`)
        assert(!errors.length, errors.join('; '))
      } finally {
        await context.close()
      }
    }
    assert(!wrong.length, `${wrong.join('; ')} ${JSON.stringify(rows)}`)
    return rows
  },
)

await check(
  `finger: in the options' sheet every row is 44 px and every control a target of 44 x 44 or more (the appearance's middle segment 36 across: its segments touch); the language list's rows 44 px (${browserName})`,
  async () => {
    const { page, context, errors } = await chromeLaid('s5-links', SITE_PARTS, fingerAt(393))
    try {
      await page.locator(await optionsButton(page)).tap()
      await page.waitForTimeout(500)
      const options = await targetsIn(page, '#pop-options')
      const names = await page.evaluate(() => window.__c.words('zh-CN'))
      const middle = await page.evaluate(
        () => document.querySelectorAll('#pop-options .seg [role="radio"]')[1]?.getAttribute('aria-label') ?? null,
      )
      await page.locator('#pop-options .row.narrow-only button').tap()
      await page.waitForTimeout(500)
      const list = await page.evaluate(() =>
        [...document.querySelectorAll('#pop-options-language [role="option"]')]
          .slice(0, 6)
          .map((o) => Math.round(o.getBoundingClientRect().height * 10) / 10),
      )
      const wrong = [
        ...options.rows.filter((h) => h !== 44).map((h) => `a row ${h} px`),
        ...under44(options.controls, middle ? { [middle]: 36 } : {}).map(
          (c) => `${c.name} hit ${JSON.stringify(c.hit)}`,
        ),
        ...list.filter((h) => h !== 44).map((h) => `a language's row ${h} px`),
      ]
      const out = {
        rows: options.rows,
        controls: options.controls.map((c) => `${c.name} ${c.box.join(',')} hit ${c.hit?.join(',')}`),
        list,
        names: names.options,
      }
      assert(!wrong.length, `${wrong.join('; ')} ${JSON.stringify(out)}`)
      assert(!errors.length, errors.join('; '))
      return out
    } finally {
      await context.close()
    }
  },
)

await check(
  `finger: on a coarse pointer the page pill's way back is a target of 44 x 44 or more, the capsule's close and action fill the capsule's height (it clips them); the capsule's choose-language action opens the language list as the one sheet (${browserName})`,
  async () => {
    const { page, context, errors } = await chromeLaid('s5-links', SITE_PARTS, fingerAt(393))
    try {
      // (a translation with passages lost: the capsule's notice and its close; a page typed: the way back in the pill)
      await page.evaluate(() => window.__c.emit({ type: 'translated', got: 10, total: 12, lost: 2, stopped: null }))
      await page.evaluate(() => window.__c.reader.do({ do: 'page', side: 'right', page: 3, jump: true }))
      await waitFor(page, () => !!document.querySelector('.capsule .close') && !!document.querySelector('.pill .back'))
      await page.waitForTimeout(400)
      const close = await targetsIn(page, '.capsule-slot')
      const pill = await targetsIn(page, '.pane[data-side="right"] .pill')
      // (the way back is the pill's first segment where one pane is shown)
      const back = pill.controls.slice(0, 1)
      // (a language the layer does not set: the capsule's choose-language action)
      await page.evaluate(() => window.__c.emit({ type: 'unavailable', why: 'target', retryAt: null }))
      await waitFor(page, () => !!document.querySelector('.capsule .chip'))
      await page.waitForTimeout(400)
      const action = await targetsIn(page, '.capsule-slot')
      await page.locator('.capsule .chip').tap()
      await page.waitForTimeout(500)
      const sheets = await sheetsOf(page)
      const out = {
        close: close.controls.map((c) => `${c.name} ${c.box.join(',')} hit ${c.hit?.join(',')}`),
        action: action.controls.map((c) => `${c.name} ${c.box.join(',')} hit ${c.hit?.join(',')}`),
        back: back.map((c) => `${c.name} ${c.box.join(',')} hit ${c.hit?.join(',')}`),
        sheets,
      }
      // (the capsule clips what it holds, for its motion: its action and close fill its own height, 34 px)
      const capsuleH = await page.evaluate(() =>
        Math.floor(document.querySelector('.capsule').getBoundingClientRect().height),
      )
      const short = [...close.controls, ...action.controls].filter(
        (c) => !c.hit || c.hit[3] < capsuleH || c.hit[2] < Math.min(capsuleH, c.box[2] + 8),
      )
      const wrong = [...short, ...under44(back)].map((c) => `${c.name} hit ${JSON.stringify(c.hit)}`)
      assert(close.controls.length && action.controls.length && back.length, `not drawn ${JSON.stringify(out)}`)
      assert(!wrong.length, `${wrong.join('; ')} ${JSON.stringify(out)}`)
      assert(
        sheets.length === 1 && sheets[0].id === 'pop-options-language' && sheets[0].modal,
        `the action's list ${JSON.stringify(out)}`,
      )
      assert(!errors.length, errors.join('; '))
      return out
    } finally {
      await context.close()
    }
  },
)

/** the right pane's pill as drawn: its words as shown (spaces out), its controls drawn, what in it can take the focus, its
 *  lines */
const pillDrawn = (page) =>
  page.evaluate(() => {
    const pill = document.querySelector('.pane[data-side="right"] .pill')
    const drawn = (el) => {
      const r = el.getBoundingClientRect(),
        cs = getComputedStyle(el)
      return r.width > 0 && r.height > 0 && cs.visibility === 'visible'
    }
    const focusable = [...pill.querySelectorAll('button, input, a[href], [tabindex]')].filter(
      (el) => drawn(el) && el.tabIndex >= 0 && !el.closest('[inert]'),
    )
    return {
      text: pill.innerText.replace(/\s+/g, ''),
      controls: [...pill.querySelectorAll('button, input')].filter(drawn).map((el) => el.className || el.tagName),
      focusable: focusable.map((el) => (el.classList.contains('back') ? 'back' : el.className || el.tagName)),
    }
  })

await check(
  `finger: the page pill on a coarse pointer at 360 px reads the page out, 9 / 15, 10 / 15, 100 / 163, and with the way back joined, one line; no arrows, no field; nothing in it takes the focus but the way back (${browserName})`,
  async () => {
    const { page, context, errors } = await chromeLaid('s5-links', SITE_PARTS, fingerAt(360))
    try {
      const rows = [],
        wrong = []
      const pill = '.pane[data-side="right"] .pill'
      for (const joined of [false, true]) {
        if (joined) {
          await page.evaluate(() => window.__c.reader.do({ do: 'page', side: 'right', page: 3, jump: true }))
          await waitFor(page, () => !!document.querySelector('.pane[data-side="right"] .pill .back'))
        }
        for (const [n, total] of [
          [9, 15],
          [10, 15],
          [100, 163],
        ]) {
          await page.evaluate(
            ([n, total]) => window.__c.emit({ type: 'page', side: 'right', page: n, pages: total }),
            [n, total],
          )
          await page.waitForTimeout(150)
          const d = {
            joined,
            n,
            total,
            ...(await pillDrawn(page)),
            // (one line: the pill its own 30 px, nothing past its width)
            ...(await page.evaluate((sel) => {
              const p = document.querySelector(sel)
              return { height: +p.getBoundingClientRect().height.toFixed(1), over: p.scrollWidth - p.clientWidth }
            }, pill)),
          }
          rows.push(d)
          const want = `${n}/${total}`
          if (!d.text.endsWith(want)) wrong.push(`${n}/${total}: read ${d.text}`)
          if (d.controls.length !== (joined ? 1 : 0)) wrong.push(`${n}/${total}: controls ${d.controls}`)
          if (JSON.stringify(d.focusable) !== JSON.stringify(joined ? ['back'] : []))
            wrong.push(`${n}/${total}: focusable ${d.focusable}`)
          if (d.height > 30.5 || d.over > 0) wrong.push(`${n}/${total}: ${d.height} px tall, ${d.over} px over`)
        }
      }
      assert(!wrong.length, `${wrong.join('; ')} ${JSON.stringify(rows)}`)
      assert(!errors.length, errors.join('; '))
      return rows.map((r) => `${r.joined ? 'back+' : ''}${r.text}`)
    } finally {
      await context.close()
    }
  },
)

await check(
  `finger: the page pill read out under a finger is read out to assistive technology too, its page and its count; on a fine pointer its field is named, its hidden copy not read twice (${browserName})`,
  async () => {
    const out = {}
    for (const [name, touch] of [
      ['coarse', true],
      ['fine', false],
    ]) {
      const { page, context, errors } = await chromeLaid('s5-links', SITE_PARTS, fingerAt(393, touch))
      try {
        await page.evaluate(() => window.__c.emit({ type: 'page', side: 'right', page: 10, pages: 15 }))
        await page.waitForTimeout(150)
        out[name] = await page.locator('.pane[data-side="right"] .pill').ariaSnapshot()
        assert(!errors.length, errors.join('; '))
      } finally {
        await context.close()
      }
    }
    const field = out.fine.match(/textbox "([^"]+)"/)?.[1] ?? null
    assert(/\b10\b/.test(out.coarse) && /\/ 15/.test(out.coarse), `under a finger: ${JSON.stringify(out.coarse)}`)
    assert(
      field && /\/ 15/.test(out.fine) && !/text: 10\b/.test(out.fine),
      `on a fine pointer: ${JSON.stringify(out.fine)}`,
    )
    return out
  },
)

await check(
  `finger: the page pill on a fine pointer at 360 px keeps its arrows and its field, each a stop of the keyboard (${browserName})`,
  async () => {
    const { page, context, errors } = await chromeLaid('s5-links', SITE_PARTS, fingerAt(360, false))
    try {
      await page.evaluate(() => window.__c.emit({ type: 'page', side: 'right', page: 10, pages: 15 }))
      await page.waitForTimeout(150)
      const d = await pillDrawn(page)
      assert(d.controls.length === 3 && d.focusable.length === 3 && d.text === '/15', JSON.stringify(d))
      assert(!errors.length, errors.join('; '))
      return d
    } finally {
      await context.close()
    }
  },
)

/** the right pane's scroll indicator: its thumb's box, its track's, the hit area of the thumb as the browser hits it over the
 *  pane's last 64 px and 40 px round the thumb, and whether a touch at its middle reaches it */
const thumbDrawn = (page) =>
  page.evaluate(() => {
    const ind = document.querySelector('.pane[data-side="right"] .indicator')
    const thumb = ind.querySelector('i')
    const t = thumb.getBoundingClientRect(),
      r = ind.getBoundingClientRect()
    let x0 = Infinity,
      y0 = Infinity,
      x1 = -Infinity,
      y1 = -Infinity
    for (let y = Math.floor(t.top - 40); y <= t.bottom + 40; y++)
      for (let x = Math.floor(r.right - 64); x < r.right; x++) {
        if (y < 0 || y >= innerHeight) continue
        const h = document.elementFromPoint(x + 0.5, y + 0.5)
        if (h && thumb.contains(h)) {
          x0 = Math.min(x0, x)
          y0 = Math.min(y0, y)
          x1 = Math.max(x1, x + 1)
          y1 = Math.max(y1, y + 1)
        }
      }
    const mid = document.elementFromPoint(t.left + t.width / 2, t.top + t.height / 2)
    return {
      thumb: [t.left, t.top, t.width, t.height].map(Math.round),
      track: [r.left, r.top, r.width, r.height].map(Math.round),
      hit: x1 > x0 ? [x0, y0, x1 - x0, y1 - y0] : null,
      reaches: !!mid && ind.contains(mid),
      live: ind.hasAttribute('data-live'),
    }
  })

await check(
  `finger: the scroll indicator's thumb on a coarse pointer is a handle of 44 x 44 or more from the pane's edge while the pane scrolls, and at rest a touch there is the page's (${browserName})`,
  async () => {
    const { page, context, errors } = await chromeLaid('s5-links', SITE_PARTS, fingerAt(393))
    try {
      // (at rest: shown by nothing for 1.5 s)
      await page.waitForTimeout(1500)
      const rest = await thumbDrawn(page)
      // (shown as a scroll of the reader's own shows it: a touch, then the pane scrolled, as a finger's scroll; a scroll by script
      // alone is the opening fit's zoom's, which hides it. The touch a tap on the page's margin, the suites' WebKit and Firefox
      // taking no finger's move)
      await page.touchscreen.tap(4, 500)
      await page.evaluate(() => {
        document.getElementById('right').scrollTop += 40
      })
      await page.waitForTimeout(150)
      const live = await thumbDrawn(page)
      const out = { rest, live }
      assert(!rest.live && !rest.reaches, `a touch at rest is the indicator's ${JSON.stringify(out)}`)
      assert(
        live.live && live.reaches && live.hit && live.hit[2] >= 44 && live.hit[3] >= 44,
        `not a 44 px handle ${JSON.stringify(out)}`,
      )
      assert(!errors.length, errors.join('; '))
      return out
    } finally {
      await context.close()
    }
  },
)

if (browserName === 'chromium')
  await check(
    "finger: the scroll indicator's thumb dragged by a finger from the first page to the last, the page it stands at read beside it while it is dragged and not after (Chromium's own touches)",
    async () => {
      const { page, context, errors } = await chromeLaid('s5-links', SITE_PARTS, fingerAt(393))
      try {
        const cdp = await context.newCDPSession(page)
        await page.mouse.move(195, 450)
        await page.mouse.wheel(0, 40)
        await page.waitForTimeout(150)
        const t = await thumbDrawn(page)
        const x = t.thumb[0] + t.thumb[2] / 2,
          y = t.thumb[1] + t.thumb[3] / 2,
          to = t.track[1] + t.track[3] + 20
        // (the thumb hides 900 ms after the pane's last scroll, and a slow machine took longer than that from the scroll above to
        // the finger: the pane scrolls once more, and the finger comes down as the thumb's time begins anew)
        await page.evaluate(
          () =>
            new Promise((shown) => {
              const pane = document.getElementById('right')
              pane.addEventListener('scroll', () => shown(), { once: true })
              pane.scrollTop += 1
            }),
        )
        const lift = await fingers(
          page,
          cdp,
          Array.from({ length: 13 }, (_, k) => [[x, y + ((to - y) * k) / 12]]),
          { hold: true },
        )
        await page.waitForTimeout(300)
        const read = () =>
          page.evaluate(() => {
            const at = document.querySelector('.pane[data-side="right"] .indicator i .at')
            const s = window.__c.controller.getState().sides.right
            const r = at?.getBoundingClientRect()
            return {
              label: at && getComputedStyle(at).display !== 'none' && r.width > 0 ? at.textContent : null,
              page: s.page,
              pages: s.pages,
            }
          })
        const held = await read()
        await lift()
        await page.waitForTimeout(400)
        const after = await read()
        const out = { t, held, after }
        assert(held.page === held.pages && held.label === String(held.pages), `the drag ${JSON.stringify(out)}`)
        assert(after.label === null, `read after the lift ${JSON.stringify(out)}`)
        assert(!errors.length, errors.join('; '))
        return out
      } finally {
        await context.close()
      }
    },
  )

// ---------------------------------------------------------------- a phone held sideways (§5): the two panes from 720 px
// Under a finger (the primary pointer coarse) the reader shows the two panes side by side from a document area of 720 px, under
// a fine pointer from 840 px as before (the owner, 2026-11-30, from his iPhone: "Held sideways, could a phone support side by
// side?"). Each row in the engine's phone (FINGER) held sideways, its window 340 px tall as a phone's browser leaves it so;
// Firefox a window of that size with a touch screen, its primary pointer coarse. By structure: the narrow mark, the panes'
// widths, the switch's segments drawn, the place read
const SIDEWAYS_H = 340
/** the engine's phone at `width` x `height`, a finger's (`touch`) or a mouse's */
const sidewaysAt = (width, height = SIDEWAYS_H, touch = true) => ({
  viewport: { width, height },
  dpr: pw.devices[FINGER].deviceScaleFactor,
  touch,
})
/** what the window shows: the reader's narrow mark, the document area's width, each pane's width (0: out of the display), the
 *  switch's segments drawn (greyed ones marked), the narrow window's words in the capsule, the primary pointer */
const sidewaysView = (page) =>
  page.evaluate(() => {
    const drawn = (el) => {
      const r = el.getBoundingClientRect()
      return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden'
    }
    const pane = (side) => {
      const c = document.getElementById(side)
      return c && drawn(c) ? c.clientWidth : 0
    }
    return {
      narrow: document.body.hasAttribute('data-axt-narrow'),
      doc: document.querySelector('main.doc').clientWidth,
      left: pane('left'),
      right: pane('right'),
      segments: [...document.querySelectorAll('.seg.display [role="radio"]')]
        .filter(drawn)
        .map(
          (el) => `${el.getAttribute('aria-label')}${el.getAttribute('aria-disabled') === 'true' ? ' (greyed)' : ''}`,
        ),
      told: !!document.querySelector('.capsule[data-kind="narrow"]:not([data-out])'),
      coarse: matchMedia('(pointer: coarse)').matches,
    }
  })
/** two panes side by side, each half the document area less the gutter; or the translation alone, the whole area */
const twoPanes = (v) => !v.narrow && Math.abs(v.left - (v.doc - 8) / 2) <= 1 && Math.abs(v.right - (v.doc - 8) / 2) <= 1
const oneOfTranslation = (v) => v.narrow && v.left === 0 && Math.abs(v.right - v.doc) <= 1
/** the place a pane reads: the page at its reading line (a quarter of its height down, the panes' READING_LINE) and how far
 *  down that page the line stands, a share of its height; null where the pane is out of the display or the line is between pages */
const placeIn = (page, side) =>
  page.evaluate((side) => {
    const c = document.getElementById(side)
    if (!c?.clientWidth) return null
    const y = c.getBoundingClientRect().top + c.clientTop + c.clientHeight * 0.25
    for (const p of c.querySelectorAll('.page[data-page-number]')) {
      const r = p.getBoundingClientRect()
      if (r.height && r.top <= y && y < r.bottom)
        return {
          page: Number(p.dataset.pageNumber),
          share: Math.round(((y - r.top) / r.height) * 10000) / 10000,
          h: Math.round(r.height * 10) / 10,
          top: Math.round(c.scrollTop * 10) / 10,
          end: Math.round((c.scrollHeight - c.clientHeight) * 10) / 10,
        }
    }
    return null
  }, side)
/** a line of a letter page as a share of its height: the fixtures' body lines are 12 pt apart on a 792 pt page */
const LINE_SHARE = 12 / 792
/** `b` reads the place `a` reads: the same page, within a line */
const samePlace = (a, b) => !!a && !!b && a.page === b.page && Math.abs(a.share - b.share) < LINE_SHARE
/** how far `b`'s reading line stands from `a`'s, down the paper: CSS px at `b`'s scale and body lines (12 pt); the pages
 *  `a.page` and `b.page` letter pages of one height, 14 px apart as laid */
const drift = (a, b) => {
  if (!a || !b) return null
  const pages = b.page - a.page + (b.share - a.share)
  const px = a.page === b.page ? pages * b.h : pages * (b.h + 14)
  return { px: Math.round(px * 10) / 10, lines: Math.round((pages / LINE_SHARE) * 100) / 100 }
}
/** the paper's right pane at page n's middle, a phone's open over s7-long (twenty-four pages), its text known */
async function sidewaysAtPage(page, n) {
  await waitFor(page, () => window.__c.reader.probe()['at.text'] != null)
  await page.evaluate((n) => window.__c.reader.do({ do: 'page', side: 'right', page: n }), n)
  await page.waitForTimeout(400)
  await page.evaluate(() => {
    const c = document.getElementById('right')
    c.scrollTop += c.clientHeight / 2
  })
  await page.waitForTimeout(900)
}
/** the window's view, each pane's place, the scale and the zoom the reader states, the sync as the reader applies it */
const sidewaysLook = async (page) => ({
  ...(await sidewaysView(page)),
  at: { left: await placeIn(page, 'left'), right: await placeIn(page, 'right') },
  ...(await page.evaluate(() => {
    const v = window.__c.reader.state().view
    return { scale: Math.round(v.scale * 10000) / 10000, zoom: v.zoom, sync: v.sync.on }
  })),
})

await check(
  `sideways: under a finger at 734 x 340 and 720 x 340 the two panes side by side, each half the document area, the switch of three displays and no narrow words; at 719 x 340 the translation alone (the website's switch of two, the extension's words) (${browserName})`,
  async () => {
    const rows = {},
      wrong = []
    for (const [rule, parts] of [
      ['extension', {}],
      ['website', SITE_PARTS],
    ])
      for (const width of [734, 720, 719]) {
        const { page, context, errors } = await chromeLaid('s5-links', parts, sidewaysAt(width))
        try {
          await page.waitForTimeout(400)
          const v = await sidewaysView(page)
          const at = `${rule} ${width}`
          rows[at] = v
          if (!v.coarse) wrong.push(`${at}: not a coarse pointer`)
          if (width >= 720) {
            if (!twoPanes(v)) wrong.push(`${at}: not two panes`)
            if (v.segments.length !== 3 || v.segments.some((s) => s.endsWith('(greyed)')))
              wrong.push(`${at}: the switch ${v.segments.join(', ')}`)
            if (v.told) wrong.push(`${at}: the narrow window's words`)
          } else {
            if (!oneOfTranslation(v)) wrong.push(`${at}: not the translation alone`)
            if (rule === 'website' && v.segments.length !== 2) wrong.push(`${at}: the switch ${v.segments.join(', ')}`)
            if (rule === 'extension' && (v.segments.length !== 3 || !v.told))
              wrong.push(`${at}: the switch ${v.segments.join(', ')}, the words ${v.told}`)
          }
          assert(!errors.length, errors.join('; '))
        } finally {
          await context.close()
        }
      }
    assert(!wrong.length, `${wrong.join('; ')} ${JSON.stringify(rows)}`)
    return rows
  },
)

await check(
  `sideways: under a mouse at 734 x 340 and 839 x 340 the translation alone, at 840 x 340 the two panes, as before (${browserName})`,
  async () => {
    const rows = {},
      wrong = []
    for (const width of [734, 839, 840]) {
      const { page, context, errors } = await chromeLaid('s5-links', {}, sidewaysAt(width, SIDEWAYS_H, false))
      try {
        await page.waitForTimeout(400)
        const v = await sidewaysView(page)
        rows[width] = v
        if (v.coarse) wrong.push(`${width}: a coarse pointer`)
        if (width < 840 ? !oneOfTranslation(v) : !twoPanes(v))
          wrong.push(`${width}: ${v.narrow ? 'one pane' : 'two panes'}`)
        assert(!errors.length, errors.join('; '))
      } finally {
        await context.close()
      }
    }
    assert(!wrong.length, `${wrong.join('; ')} ${JSON.stringify(rows)}`)
    return rows
  },
)

await check(
  `sideways: a fine pointer's reader at 700, 780, 839, 840 and 1400 x 900 px, as it was (a reading, to be compared with the line's: the narrow mark, the panes, the scale, every control of the bar and its box, the bar's pixels and the window's; s5-links, both hosts' parts, ${browserName})`,
  async () => {
    const rows = {}
    for (const [rule, parts] of [
      ['extension', {}],
      ['website', SITE_PARTS],
    ])
      for (const width of [700, 780, 839, 840, 1400]) {
        const { page, context, errors } = await chromeLaid('s5-links', parts, {
          viewport: { width, height: 900 },
          touch: false,
        })
        try {
          await page.waitForTimeout(1500)
          const v = await sidewaysView(page)
          const b = await barDrawn(page, 0)
          // (the pixels twice, a second apart: `steady` says whether the window still moved, a page being drawn or the
          // translation's progress running, which a comparison of two runs must leave out)
          const hash = async (clip) =>
            createHash('sha256')
              .update(await page.screenshot(clip ? { clip } : {}))
              .digest('hex')
              .slice(0, 16)
          const bar = { x: 0, y: 0, width, height: 44 }
          const first = [await hash(bar), await hash(null)]
          await page.waitForTimeout(1000)
          const second = [await hash(bar), await hash(null)]
          rows[`${rule} ${width}`] = {
            narrow: v.narrow,
            panes: [v.doc, v.left, v.right],
            segments: v.segments,
            coarse: v.coarse,
            scale: await scaleOf(page),
            controls: b.controls.map((c) => `${c.name} ${c.box.join(',')}`),
            bar: second[0],
            window: second[1],
            steady: first[0] === second[0] && first[1] === second[1],
          }
          assert(!errors.length, errors.join('; '))
        } finally {
          await context.close()
        }
      }
    return rows
  },
)

/** the laid links of the right pane in its view, the first one put at the pane's middle first: each one's drawn box, its hit
 *  area as the browser hits it (elementFromPoint over its box and 12 px round it, at whole CSS px) and the box of its widened
 *  area (its box's ::before, null where none is drawn); and every pair of neighbours whose widened areas overlap */
const linkHits = (page) =>
  page.evaluate(async () => {
    const c = document.getElementById('right')
    const first = c.querySelector('a.axt-link > .axt-link-box')
    if (first) {
      const r = first.getBoundingClientRect(),
        v = c.getBoundingClientRect()
      c.scrollTop += r.top - (v.top + v.height / 2)
      await new Promise((ok) => setTimeout(ok, 600))
    }
    const v = c.getBoundingClientRect()
    const round = (r) => [r[0], r[1], r[2] - r[0], r[3] - r[1]].map((x) => Math.round(x * 10) / 10)
    const links = [...c.querySelectorAll('a.axt-link')].filter((a) => {
      const r = a.getBoundingClientRect()
      return (
        r.width > 0 &&
        r.top >= v.top + 12 &&
        r.bottom <= v.bottom - 12 &&
        r.left >= v.left + 12 &&
        r.right <= v.right - 12
      )
    })
    const rows = links.map((a) => {
      const box = a.querySelector('.axt-link-box'),
        r = box.getBoundingClientRect(),
        cs = getComputedStyle(box, '::before')
      const before =
        cs.content === 'none' || cs.position !== 'absolute'
          ? null
          : [
              r.left + Number.parseFloat(cs.left),
              r.top + Number.parseFloat(cs.top),
              r.right - Number.parseFloat(cs.right),
              r.bottom - Number.parseFloat(cs.bottom),
            ]
      let x0 = Infinity,
        y0 = Infinity,
        x1 = -Infinity,
        y1 = -Infinity
      for (let y = Math.floor(r.top - 12); y <= r.bottom + 12; y++)
        for (let x = Math.floor(r.left - 12); x <= r.right + 12; x++)
          if (document.elementFromPoint(x + 0.5, y + 0.5)?.closest('a.axt-link') === a) {
            x0 = Math.min(x0, x)
            y0 = Math.min(y0, y)
            x1 = Math.max(x1, x + 1)
            y1 = Math.max(y1, y + 1)
          }
      return {
        name: a.getAttribute('aria-label')?.slice(0, 24),
        box: round([r.left, r.top, r.right, r.bottom]),
        hit: x1 > x0 ? [x0, y0, x1 - x0, y1 - y0] : null,
        before: before && round(before),
        raw: before,
      }
    })
    const over = []
    for (let i = 0; i < rows.length; i++)
      for (let j = i + 1; j < rows.length; j++) {
        const a = rows[i].raw,
          b = rows[j].raw
        if (!a || !b) continue
        const w = Math.min(a[2], b[2]) - Math.max(a[0], b[0]),
          h = Math.min(a[3], b[3]) - Math.max(a[1], b[1])
        if (w > 0.01 && h > 0.01)
          over.push(`${rows[i].name} / ${rows[j].name}: ${Math.round(w * 100) / 100} x ${Math.round(h * 100) / 100}`)
      }
    return { links: rows.map(({ raw, ...x }) => x), over, narrow: document.body.hasAttribute('data-axt-narrow') }
  })

await check(
  `finger: a laid link's hit area is widened under a finger at any width, two panes at 734 x 340 as on the narrow layout (393 x 760), never over a neighbour's; a mouse's as it was, widened on the narrow layout (734 x 340) and not in two panes (1400 x 900) (s5-links, ${browserName})`,
  async () => {
    const rows = {},
      wrong = []
    for (const [name, at, widened] of [
      ['finger 734 x 340', sidewaysAt(734), true],
      ['finger 393 x 760', sidewaysAt(393, 760), true],
      ['mouse 734 x 340', sidewaysAt(734, SIDEWAYS_H, false), true],
      ['mouse 1400 x 900', { viewport: { width: 1400, height: 900 }, touch: false }, false],
    ]) {
      const { page, context, errors } = await chromeLaid('s5-links', {}, at)
      try {
        await page.waitForTimeout(600)
        const h = await linkHits(page)
        rows[name] = h
        if (!h.links.length) wrong.push(`${name}: no link in view`)
        for (const l of h.links) {
          if (widened !== !!l.before) wrong.push(`${name}: ${l.name} ${widened ? 'not widened' : 'widened'}`)
          if (!l.hit) wrong.push(`${name}: ${l.name} not hit`)
        }
        if (h.over.length) wrong.push(`${name}: over a neighbour's ${h.over.join('; ')}`)
        assert(!errors.length, errors.join('; '))
      } finally {
        await context.close()
      }
    }
    assert(!wrong.length, `${wrong.join('; ')} ${JSON.stringify(rows)}`)
    return rows
  },
)

await check(
  `finger: the bar under a finger at 393 x 760 and 734 x 340, as it was (a reading, to be compared with the line's: every control of the bar, its box and its hit area, the bar's pixels and the window's; s5-links, both hosts' parts, ${browserName})`,
  async () => {
    const rows = {}
    for (const [rule, parts] of [
      ['extension', {}],
      ['website', SITE_PARTS],
    ])
      for (const [width, height] of [
        [393, 760],
        [734, SIDEWAYS_H],
      ]) {
        const { page, context, errors } = await chromeLaid('s5-links', parts, sidewaysAt(width, height))
        try {
          await page.waitForTimeout(2500)
          const b = await barDrawn(page)
          // (the pixels twice, a second apart: `steady` says whether the window still moved, which a comparison of two runs
          // must leave out)
          const hash = async (clip) =>
            createHash('sha256')
              .update(await page.screenshot(clip ? { clip } : {}))
              .digest('hex')
              .slice(0, 16)
          const bar = { x: 0, y: 0, width, height: 44 }
          const first = [await hash(bar), await hash(null)]
          await page.waitForTimeout(1000)
          const second = [await hash(bar), await hash(null)]
          rows[`${rule} ${width} x ${height}`] = {
            coarse: await page.evaluate(() => matchMedia('(pointer: coarse)').matches),
            controls: b.controls.map((c) => `${c.name} ${c.box.join(',')} hit ${c.hit?.join(',') ?? 'none'}`),
            bar: second[0],
            window: second[1],
            steady: first[0] === second[0] && first[1] === second[1],
          }
          assert(!errors.length, errors.join('; '))
        } finally {
          await context.close()
        }
      }
    return rows
  },
)

await check(
  `sideways: a phone turned from 393 x 760 to 734 x 340 shows the two panes at the page and the line it read, in step (the sync on, as stored), at the text's fit; turned back, the translation alone at that line, at the text's fit; three times round, the place never walking (s7-long, ${browserName})`,
  async () => {
    const { page, context, errors } = await chromeLaid('s7-long', {}, sidewaysAt(393, 760))
    try {
      const t = textOf('s7-long')
      await sidewaysAtPage(page, 12)
      const upright = await sidewaysLook(page)
      const fit = (v) => Math.round(fitRule(v.right, t.pageW, t.block[1] - t.block[0]) * 10000) / 10000
      const rounds = [],
        wrong = []
      for (let i = 1; i <= 3; i++) {
        await page.setViewportSize({ width: 734, height: SIDEWAYS_H })
        await page.waitForTimeout(900)
        const turned = await sidewaysLook(page)
        await page.setViewportSize({ width: 393, height: 760 })
        await page.waitForTimeout(900)
        const back = await sidewaysLook(page)
        rounds.push({
          turned: { at: turned.at, scale: turned.scale, drift: drift(upright.at.right, turned.at.right) },
          back: { at: back.at.right, scale: back.scale, drift: drift(upright.at.right, back.at.right) },
        })
        if (!twoPanes(turned)) wrong.push(`round ${i}, turned: not two panes`)
        if (!samePlace(upright.at.right, turned.at.right)) wrong.push(`round ${i}, turned: not the place read`)
        if (!samePlace(turned.at.right, turned.at.left)) wrong.push(`round ${i}, turned: the panes not in step`)
        if (!turned.sync || turned.zoom !== 'text-width' || Math.abs(turned.scale - fit(turned)) > 0.002)
          wrong.push(`round ${i}, turned: the sync or the text's fit (${turned.scale} for ${fit(turned)})`)
        if (!oneOfTranslation(back)) wrong.push(`round ${i}, back: not the translation alone`)
        if (!samePlace(upright.at.right, back.at.right)) wrong.push(`round ${i}, back: not the place read`)
        if (back.zoom !== 'text-width' || Math.abs(back.scale - fit(back)) > 0.002)
          wrong.push(`round ${i}, back: the text's fit (${back.scale} for ${fit(back)})`)
      }
      const out = { upright: { at: upright.at.right, scale: upright.scale }, rounds }
      assert(upright.coarse && oneOfTranslation(upright) && upright.at.right, `upright ${JSON.stringify(out)}`)
      assert(!wrong.length, `${wrong.join('; ')} ${JSON.stringify(out)}`)
      assert(!errors.length, errors.join('; '))
      return out
    } finally {
      await context.close()
    }
  },
)

// (the place a resize keeps, under a fine pointer, at a fit: s7-long's right pane at page 12's middle, two panes. A window resized
// in one step in both width and height (maximised, snapped); in width alone and in height alone as guards; a corner dragged 300 px
// in many small steps, a reading of its drift)
/** a fine pointer's window of `width` x `height` over s7-long, its right pane at page 12's middle */
async function fineAtPage(width, height) {
  const opened = await chromeLaid('s7-long', {}, { viewport: { width, height }, touch: false })
  await sidewaysAtPage(opened.page, 12)
  return opened
}
await check(
  `resize: a fine pointer's window resized in one step in width and height at a fit (1400 x 900 to 1000 x 500 and back, three times) keeps the page and the line it read, the panes in step; in width alone it keeps them, and in height alone, the scale standing, nothing moves (the browser keeps the view's top) (s7-long, ${browserName})`,
  async () => {
    const out = {},
      wrong = []
    for (const [kind, other] of [
      ['both', [1000, 500]],
      ['width', [1000, 900]],
      ['height', [1400, 500]],
    ]) {
      const { page, context, errors } = await fineAtPage(1400, 900)
      try {
        const start = await sidewaysLook(page)
        const steps = []
        for (let i = 1; i <= (kind === 'both' ? 3 : 1); i++)
          for (const [w, h] of [other, [1400, 900]]) {
            await page.setViewportSize({ width: w, height: h })
            await page.waitForTimeout(900)
            const v = await sidewaysLook(page)
            steps.push({
              at: `${w}x${h}`,
              scale: v.scale,
              zoom: v.zoom,
              right: v.at.right,
              drift: drift(start.at.right, v.at.right),
              inStep: samePlace(v.at.right, v.at.left),
            })
            if (!twoPanes(v)) wrong.push(`${kind} ${w}x${h}: not two panes`)
            if (v.zoom !== 'page-width') wrong.push(`${kind} ${w}x${h}: the zoom ${v.zoom}`)
            if (!samePlace(v.at.right, v.at.left)) wrong.push(`${kind} ${w}x${h}: the panes not in step`)
            if (kind === 'height' && w === 1400 && h === 500) {
              if (Math.abs(v.at.right.top - start.at.right.top) > 1) wrong.push(`height: the view moved`)
            } else if (!samePlace(start.at.right, v.at.right)) wrong.push(`${kind} ${w}x${h}: not the place read`)
          }
        out[kind] = { start: { scale: start.scale, right: start.at.right }, steps }
        assert(!errors.length, errors.join('; '))
      } finally {
        await context.close()
      }
    }
    assert(!wrong.length, `${wrong.join('; ')} ${JSON.stringify(out)}`)
    return out
  },
)
await check(
  `resize: a fine pointer's window corner dragged 300 px, in thirty steps a frame apart, from 1400 x 900 to 1100 x 600 and back: the place read's drift (a reading; s7-long, ${browserName})`,
  async () => {
    const { page, context, errors } = await fineAtPage(1400, 900)
    try {
      const start = await sidewaysLook(page)
      const legs = {}
      for (const [leg, sign] of [
        ['in', -1],
        ['out', 1],
      ]) {
        for (let i = 1; i <= 30; i++) {
          const d = sign < 0 ? i * 10 : 300 - i * 10
          await page.setViewportSize({ width: 1400 - d, height: 900 - d })
          await page.waitForTimeout(20)
        }
        await page.waitForTimeout(900)
        const v = await sidewaysLook(page)
        legs[leg] = { scale: v.scale, right: v.at.right, drift: drift(start.at.right, v.at.right) }
      }
      assert(!errors.length, errors.join('; '))
      return { start: { scale: start.scale, right: start.at.right }, ...legs }
    } finally {
      await context.close()
    }
  },
)
await check(
  `resize: a fresh open, not scrolled by the reader, resized in one step in width and height at a fit (1400 x 900 to 1000 x 500) keeps the page and the line it read, the panes in step (s7-long, ${browserName})`,
  async () => {
    const { page, context, errors } = await chromeLaid(
      's7-long',
      {},
      { viewport: { width: 1400, height: 900 }, touch: false },
    )
    try {
      await page.waitForTimeout(900)
      const start = await sidewaysLook(page)
      await page.setViewportSize({ width: 1000, height: 500 })
      await page.waitForTimeout(900)
      const v = await sidewaysLook(page)
      const out = {
        start: { scale: start.scale, right: start.at.right },
        after: { scale: v.scale, right: v.at.right },
        drift: drift(start.at.right, v.at.right),
      }
      assert(v.scale !== start.scale, `the fit not laid again ${JSON.stringify(out)}`)
      assert(samePlace(start.at.right, v.at.right), `not the place read ${JSON.stringify(out)}`)
      assert(samePlace(v.at.right, v.at.left), `the panes not in step ${JSON.stringify(out)}`)
      assert(!errors.length, errors.join('; '))
      return out
    } finally {
      await context.close()
    }
  },
)

await check(
  `resize: in height alone at a fit (1400 x 900 to 1400 x 500), the scale standing, then a zoom (twice the scale, the controller's) with no scroll between: the zoom keeps the line read at the window's new height (s7-long, ${browserName})`,
  async () => {
    const { page, context, errors } = await fineAtPage(1400, 900)
    try {
      const start = await sidewaysLook(page)
      await page.setViewportSize({ width: 1400, height: 500 })
      await page.waitForTimeout(900)
      const shorter = await sidewaysLook(page)
      await page.evaluate((k) => window.__c.controller.zoomTo(k), Math.round(shorter.scale * 200) / 100)
      await page.waitForTimeout(900)
      const zoomed = await sidewaysLook(page)
      const out = {
        start: { scale: start.scale, right: start.at.right },
        shorter: { scale: shorter.scale, right: shorter.at.right },
        zoomed: { scale: zoomed.scale, right: zoomed.at.right },
        drift: drift(shorter.at.right, zoomed.at.right),
      }
      assert(shorter.scale === start.scale, `the scale moved at the height alone ${JSON.stringify(out)}`)
      assert(zoomed.scale > shorter.scale * 1.9, `not zoomed ${JSON.stringify(out)}`)
      assert(samePlace(shorter.at.right, zoomed.at.right), `not the line read at the new height ${JSON.stringify(out)}`)
      assert(!errors.length, errors.join('; '))
      return out
    } finally {
      await context.close()
    }
  },
)

await check(
  `resize: in height alone at a fixed zoom (100 %, 1400 x 900 to 1400 x 500), then a page typed (one of the reader's jumps): the page typed is the jump's, Back returns to the page left and Forward to the page typed (s7-long, ${browserName})`,
  async () => {
    const { page, context, errors } = await fineAtPage(1400, 900)
    try {
      await page.evaluate(() => window.__c.controller.zoomTo(1))
      await page.waitForTimeout(900)
      await page.evaluate(() => {
        document.getElementById('right').scrollTop += 60
      })
      await page.waitForTimeout(600)
      await page.setViewportSize({ width: 1400, height: 500 })
      await page.waitForTimeout(900)
      const left = await placeIn(page, 'right')
      await page.evaluate(() => window.__c.controller.goToPage('right', 18, { jump: true }))
      await page.waitForTimeout(900)
      const typed = await placeIn(page, 'right')
      await page.goBack({ timeout: 3000 }).catch(() => {})
      await page.waitForTimeout(900)
      const back = await placeIn(page, 'right')
      await page.goForward({ timeout: 3000 }).catch(() => {})
      await page.waitForTimeout(900)
      const forward = await placeIn(page, 'right')
      const out = { left, typed, back, forward }
      assert(typed?.page === 18, `not at the page typed ${JSON.stringify(out)}`)
      assert(back?.page === left?.page, `Back not to the page left ${JSON.stringify(out)}`)
      assert(forward?.page === 18, `Forward not to the page typed ${JSON.stringify(out)}`)
      assert(!errors.length, errors.join('; '))
      return out
    } finally {
      await context.close()
    }
  },
)

await check(
  `resize: at the paper's end a window made taller in one step (a fine pointer's 1000 x 500 to 1400 x 900; a finger's 734 x 340 turned to 393 x 760), where the browser holds the scroll within its new end before the reader runs: the view stays at the paper's end, its last lines in view; the place read's drift a reading (s7-long, ${browserName})`,
  async () => {
    const out = {}
    for (const [who, from, to, o] of [
      ['fine', [1000, 500], [1400, 900], { touch: false }],
      ['finger', [734, SIDEWAYS_H], [393, 760], sidewaysAt(734)],
    ]) {
      const { page, context, errors } = await chromeLaid(
        's7-long',
        {},
        {
          ...o,
          viewport: { width: from[0], height: from[1] },
        },
      )
      try {
        await waitFor(page, () => window.__c.reader.probe()['at.text'] != null)
        await page.evaluate(() => window.__c.reader.do({ do: 'page', side: 'right', page: 24 }))
        await page.waitForTimeout(400)
        await page.evaluate(() => {
          const c = document.getElementById('right')
          c.scrollTop = c.scrollHeight
        })
        await page.waitForTimeout(900)
        const end = await sidewaysLook(page)
        await page.setViewportSize({ width: to[0], height: to[1] })
        await page.waitForTimeout(900)
        const taller = await sidewaysLook(page)
        out[who] = { end: end.at.right, taller: taller.at.right, drift: drift(end.at.right, taller.at.right) }
        // (the view at the paper's end before and after: its scroll within a px of the scroll's end)
        assert(
          !!end.at.right && Math.abs(end.at.right.end - end.at.right.top) <= 1,
          `${who}: not at the end before ${JSON.stringify(out)}`,
        )
        assert(
          !!taller.at.right && Math.abs(taller.at.right.end - taller.at.right.top) <= 1,
          `${who}: the view left the paper's end ${JSON.stringify(out)}`,
        )
        assert(!errors.length, errors.join('; '))
      } finally {
        await context.close()
      }
    }
    return out
  },
)

// ---------------------------------------------------------------- the reader's own zoom through a display (§3)
/** the pane shown (the right's where both are): its width, its page's, how far across it is scrolled, the place it reads, and
 *  the reader's zoom */
const zoomLook = async (page) => {
  const look = await page.evaluate(() => {
    const c = ['right', 'left'].map((s) => document.getElementById(s)).find((x) => x.clientWidth > 0)
    const { scale, zoom } = window.__c.reader.state().view
    const w = Math.round(c.querySelector('.page').getBoundingClientRect().width)
    return { side: c.id, pane: c.clientWidth, w, x: Math.round(c.scrollLeft), scale, zoom }
  })
  return { ...look, at: await placeIn(page, look.side) }
}
for (const [who, o, turned, fit] of [
  ['a phone', sidewaysAt(390, 844), { width: 844, height: 390 }, 'text-width'],
  ['a wide window', { viewport: { width: 1440, height: 900 } }, { width: 1200, height: 900 }, 'page-width'],
])
  await check(
    `resize: ${who}: a zoom of the reader's own (200 %, a step, the page's own size) is kept by a display that shows as many sides, at the place read, there and back, and through a turn after it; so is a fit of the menu, a turn fitting by it; another count of sides lays the opening fit (s7-long, ${browserName})`,
    async () => {
      const { page, context, errors } = await chromeLaid('s7-long', {}, o)
      const put = async (d) => {
        await page.evaluate((x) => window.__c.controller.setDisplay(x), d)
        await page.waitForTimeout(400)
        return zoomLook(page)
      }
      const zoom = async (what, x) => {
        await page.evaluate(([f, v]) => window.__c.controller[f](v), [what, x])
        await page.waitForTimeout(500)
      }
      // (the place within the page, not the scroll: PDF.js rounds the left's page boxes to its canvases' pixels, a few px a page)
      const same = (a, b) =>
        a.scale === b.scale &&
        Math.abs(a.x - b.x) <= 1 &&
        a.at?.page === b.at?.page &&
        Math.abs(a.at.share - b.at.share) < 0.002
      const out = {}
      try {
        await waitFor(page, () => window.__c.reader.probe()['at.text'] != null)
        await put('translation')
        for (const [name, what, x] of [
          ['200 %', 'zoomTo', 2],
          ['a step', 'zoomBy', 1.4],
          ['its own size', 'zoomTo', 'page-actual'],
        ]) {
          await zoom('zoomTo', 'page-width')
          await zoom(what, x)
          await page.evaluate(() => {
            const c = document.getElementById('right')
            c.scrollTo(Math.min(120, (c.scrollWidth - c.clientWidth) / 2), c.scrollHeight / 2)
          })
          await page.waitForTimeout(400)
          const from = await zoomLook(page)
          const there = await put('original')
          const back = await put('translation')
          await page.setViewportSize(turned)
          await page.waitForTimeout(500)
          const after = await zoomLook(page)
          await page.setViewportSize(o.viewport)
          await page.waitForTimeout(500)
          out[name] = { from, there, back, turned: after }
          const says = `${name} ${JSON.stringify(out[name])}`
          assert(there.side === 'left' && back.side === 'right', `not the display asked: ${says}`)
          assert(same(from, there) && there.zoom === from.zoom, `not kept by the original: ${says}`)
          assert(same(from, back) && back.zoom === from.zoom, `not kept back in the translation: ${says}`)
          assert(after.scale === from.scale && after.zoom === from.zoom, `not kept by the turn: ${says}`)
        }
        // (a fit of the menu: laid as it was, and by its own rule after a turn)
        for (const z of ['page-width', 'page-fit']) {
          await zoom('zoomTo', z)
          const from = await zoomLook(page)
          const there = await put('original')
          const back = await put('translation')
          await page.setViewportSize(turned)
          await page.waitForTimeout(500)
          const after = await zoomLook(page)
          await zoom('zoomTo', z)
          const anew = await zoomLook(page)
          await page.setViewportSize(o.viewport)
          await page.waitForTimeout(500)
          out[z] = { from, there, back, turned: after }
          const says = `${z} ${JSON.stringify({ ...out[z], anew })}`
          const near = (a, b) => a.zoom === z && b.zoom === z && Math.abs(a.scale - b.scale) < 0.002
          assert(near(from, there) && near(from, back), `the fit not kept: ${says}`)
          assert(near(after, anew), `not fitted by it at the turn: ${says}`)
        }
        if (who === 'a wide window') {
          await zoom('zoomTo', 2)
          const both = await put('bilingual')
          await zoom('zoomTo', 2)
          const alone = await put('original')
          out.widths = { both, alone }
          const says = JSON.stringify(out.widths)
          assert(both.zoom === fit && Math.abs(both.w - (both.pane - 40)) <= 1, `side by side not fitted: ${says}`)
          assert(alone.zoom === fit && Math.abs(alone.w - 1060) <= 1, `one side not fitted: ${says}`)
        }
        assert(!errors.length, errors.join('; '))
        return out
      } finally {
        await context.close()
      }
    },
  )

/** in the page, before a paper is opened: the first page's answer of PDF.js's worker held, and given in the microtasks after the
 *  reader marks the original shown, so that the pages are laid between a display's change and its frame */
const heldToSwitch = () => {
  let held = []
  let open = false
  const add = Worker.prototype.addEventListener
  Worker.prototype.addEventListener = function (type, fn, ...rest) {
    if (type !== 'message') return add.call(this, type, fn, ...rest)
    return add.call(
      this,
      type,
      function (e) {
        if (!open && e.data?.data?.view && e.data.data.ref !== undefined) held.push(() => fn.call(this, e))
        else fn.call(this, e)
      },
      ...rest,
    )
  }
  window.__held = () => held.length
  const set = Element.prototype.setAttribute
  Element.prototype.setAttribute = function (name, value) {
    set.call(this, name, value)
    if (name !== 'data-axt-pdf-mode' || value !== 'original' || !held.length) return
    queueMicrotask(() => {
      open = true
      for (const f of held) f()
      held = []
    })
  }
}
await check(
  `resize: the first page laid in the very frame of a display's change: the zoom the reader pressed before it stands (Ctrl and + at 390 px under a finger, at 700 and 1440 px under a mouse; the page's width at 390 px, whose opening fit is the text's) (s1-columns, ${browserName})`,
  async () => {
    const out = {}
    for (const [who, o, key] of [
      ['phone', sidewaysAt(390, 844), 'Control+='],
      ['phone, its width', sidewaysAt(390, 844), null],
      ['tile', { viewport: { width: 700, height: 900 } }, 'Control+='],
      ['wide', { viewport: { width: 1440, height: 900 } }, 'Control+='],
    ]) {
      const { page, context, errors } = await newPage({ ...o, path: 'chrome.html' })
      try {
        await page.evaluate(heldToSwitch)
        await page.evaluate(() => window.__c.open('s1-columns', {}))
        await waitFor(page, () => window.__held() > 0)
        await page.evaluate(() => window.__c.controller.setDisplay('translation'))
        await page.waitForTimeout(200)
        if (key) await page.keyboard.press(key)
        else await page.evaluate(() => window.__c.controller.zoomTo('page-width'))
        await page.waitForTimeout(100)
        await page.locator('.seg.display [role=radio]').first().click()
        await waitFor(page, () => window.__c.reader.probe()['at.leftDrawn'] != null)
        await page.waitForTimeout(400)
        const v = await zoomLook(page)
        out[who] = v
        const fit = Math.min(v.pane - 40, 1060)
        const says = JSON.stringify(out)
        assert(v.side === 'left', `not the original: ${says}`)
        if (!key) assert(v.zoom === 'page-width' && Math.abs(v.scale * 816 - fit) < 1, `${who}: not kept: ${says}`)
        else assert(v.zoom === null && v.w > fit * 1.05, `${who}: the step taken back: ${says}`)
        assert(!errors.length, errors.join('; '))
      } finally {
        await context.close()
      }
    }
    return out
  },
)
for (const [who, o, cut] of [
  ['a finger', sidewaysAt(944, 844), 720],
  ['a mouse', { viewport: { width: 944, height: 844 } }, 840],
])
  await check(
    `resize: ${who}: one side shown stays one side whatever its pane's width does, across the narrow window's bound (${cut} px) and as the contents open and close: the zoom of the reader's own stands at its place, a fit is laid by its own rule; two sides become one, or one two, and the opening fit is laid; one pane a pixel narrower than the other is as good as another (s7-long, ${browserName})`,
    async () => {
      const { page, context, errors } = await chromeLaid('s7-long', {}, o)
      const does = async (f, ...a) => {
        await page.evaluate(([g, x]) => window.__c.controller[g](...x), [f, a])
        await page.waitForTimeout(400)
      }
      const wide = async (width) => {
        await page.setViewportSize({ width, height: 844 })
        await page.waitForTimeout(500)
        return zoomLook(page)
      }
      const contents = async () => {
        await page.locator('button[aria-controls="axt-contents"]').first().click()
        await page.waitForTimeout(600)
        return zoomLook(page)
      }
      const opening = o.touch ? 'text-width' : 'page-width'
      const out = {}
      try {
        await waitFor(page, () => window.__c.reader.probe()['at.text'] != null)
        for (const d of ['original', 'translation']) {
          await does('setDisplay', d)
          await wide(cut)
          await does('zoomTo', 2)
          await page.evaluate(() => {
            const c = ['right', 'left'].map((s) => document.getElementById(s)).find((x) => x.clientWidth > 0)
            c.scrollTo(120, c.scrollHeight / 2)
          })
          await page.waitForTimeout(300)
          const from = await zoomLook(page)
          const seen = [await wide(cut - 1), await wide(cut), await wide(944), await contents(), await contents()]
          out[d] = { from, seen }
          const says = `${d} ${JSON.stringify(out[d])}`
          assert(seen[3].pane < cut && seen[4].pane === 944, `the contents took no width: ${says}`)
          assert(
            seen.every(
              (v) => v.scale === 2 && v.zoom === 2 && Math.abs(v.x - from.x) <= 1 && v.at.page === from.at.page,
            ),
            `the reader's own zoom not kept: ${says}`,
          )
          await does('zoomTo', 'page-width')
          const fits = [await wide(cut - 1), await wide(cut), await wide(944), await contents(), await contents()]
          out[`${d}, its width`] = fits
          assert(
            fits.every((v) => v.zoom === 'page-width' && Math.abs(v.scale * 816 - Math.min(v.pane - 40, 1060)) < 1),
            `not at the fit chosen: ${d} ${JSON.stringify(fits)}`,
          )
        }
        // (two sides and one, by the display and by the window's bound)
        const counted = []
        const moved = async (what, f) => {
          await does('zoomTo', 2)
          await f()
          await page.waitForTimeout(300)
          counted.push([what, await zoomLook(page)])
        }
        await moved('one to two', () => does('setDisplay', 'bilingual'))
        await moved('two to one', () => wide(cut - 1))
        await moved('one to two at the bound', () => wide(cut))
        await moved('two to the original', () => does('setDisplay', 'original'))
        out.counted = counted
        assert(
          counted.every(([, v]) => v.zoom === opening && v.scale < 2),
          `the opening fit not laid: ${JSON.stringify(counted)}`,
        )
        await wide(944)
        await page.addStyleTag({ content: '#left { right: 1px !important; }' })
        await page.waitForTimeout(300)
        await does('zoomTo', 2)
        const pixel = [await zoomLook(page)]
        for (const d of ['translation', 'original']) {
          await does('setDisplay', d)
          pixel.push(await zoomLook(page))
        }
        out.pixel = pixel
        assert(pixel[0].pane === pixel[1].pane - 1, `the panes as wide: ${JSON.stringify(pixel)}`)
        assert(
          pixel.every((v) => v.scale === 2 && v.zoom === 2),
          `fitted for a pixel: ${JSON.stringify(pixel)}`,
        )
        assert(!errors.length, errors.join('; '))
        return out
      } finally {
        await context.close()
      }
    },
  )

// ---------------------------------------------------------------- the part in view sharp, whatever its pane does (§11.8)
/** pane `side`'s pages in view, past PDF.js's canvas cap: each one's page and crops at the screen's own pixels where it is seen
 *  (the whole page's canvas so, or its detail canvas over the part in view; the crops' canvas alike), and how many are not */
const coarseIn = (page, side) =>
  page.evaluate((id) => {
    const view = document.getElementById(id).getBoundingClientRect()
    const own = (c) => c.width / c.getBoundingClientRect().width >= 0.95 * devicePixelRatio
    const out = { pages: [], detailed: 0, coarse: 0 }
    for (const div of document.querySelectorAll(`#${id} .pdfViewer > .page`)) {
      const b = div.getBoundingClientRect()
      const seen = [
        Math.max(b.left, view.left),
        Math.max(b.top, view.top),
        Math.min(b.right, view.right),
        Math.min(b.bottom, view.bottom),
      ]
      if (seen[2] - seen[0] < 8 || seen[3] - seen[1] < 8) continue
      const over = (c) => {
        const r = c.getBoundingClientRect()
        return r.left <= seen[0] + 2 && r.top <= seen[1] + 2 && r.right >= seen[2] - 2 && r.bottom >= seen[3] - 2
      }
      const [whole, detail] = div.querySelectorAll('.canvasWrapper canvas')
      const [crops, cut] = ['axt-crops', 'axt-crops-detail'].map((k) => div.querySelector(`canvas.${k}`))
      const isSharp = !!whole && (own(whole) || (!!detail && detail.width > 0 && own(detail) && over(detail)))
      // (the crops cut for the detail canvas stand over the hole its area leaves in the page's)
      const cropsSharp =
        !crops || own(crops) || (isSharp && !!cut && cut.width > 0 && own(cut) && !!crops.style.clipPath)
      out.pages.push({ n: Number(div.dataset.pageNumber), page: isSharp, crops: cropsSharp })
      if (cut) out.detailed++
      if (!isSharp || !cropsSharp) out.coarse++
    }
    return out
  }, side)
/** pane `side` once its part in view is sharp, or as it stands after `ms` */
const sharpened = async (page, side, ms = 3000) => {
  const until = performance.now() + ms
  let seen = await coarseIn(page, side)
  while ((!seen.pages.length || seen.coarse) && performance.now() < until) {
    await page.waitForTimeout(50)
    seen = await coarseIn(page, side)
  }
  return seen
}
/** `display` alone at a zoom past PDF.js's canvas cap, a formula's page read, the translation's pane out of the original's
 *  display at no width, as the website's sheet takes it out (web/src/v2/reader.css) */
const SIDE_OF = { original: 'left', translation: 'right' }
const pastCap = async (o, zoom, display = 'translation') => {
  const opened = await chromeLaid('s1-columns', {}, o)
  const { page } = opened
  await page.addStyleTag({
    content:
      ':root body[data-axt-pdf-mode="original"] .pane[data-side="right"] { display: block; position: absolute; inset-block: 0; inline-size: 0; visibility: hidden }',
  })
  await page.evaluate((d) => window.__c.controller.setDisplay(d), display)
  await page.waitForTimeout(400)
  await page.evaluate((z) => window.__c.controller.zoomTo(z), zoom)
  await page.waitForTimeout(500)
  await page.evaluate((id) => {
    const c = document.getElementById(id)
    c.scrollTo((c.scrollWidth - c.clientWidth) / 4, 500)
  }, SIDE_OF[display])
  return opened
}
await check(
  `resize: a phone at 200 %: the translation left for the original as it scrolls, its pane then at no width, and back: the part in view is drawn at the screen's own pixels, the page and its formulas (s1-columns, ${browserName})`,
  async () => {
    const { page, context, errors } = await pastCap(sidewaysAt(390, 844), 2)
    try {
      const from = await sharpened(page, 'right')
      const out = { from, back: [] }
      assert(!from.coarse && from.detailed > 0, `not sharp to begin with: ${JSON.stringify(out)}`)
      for (let i = 0; i < 3; i++) {
        await page.evaluate(
          () =>
            new Promise((done) => {
              const c = document.getElementById('right')
              c.addEventListener('scroll', () => done(window.__c.controller.setDisplay('original')), { once: true })
              c.scrollTop += 12
            }),
        )
        await page.waitForTimeout(500)
        await page.evaluate(() => window.__c.controller.setDisplay('translation'))
        out.back.push(await sharpened(page, 'right'))
      }
      assert(
        out.back.every((v) => v.pages.length && !v.coarse),
        `the part in view left coarse: ${JSON.stringify(out)}`,
      )
      assert(!errors.length, errors.join('; '))
      return out
    } finally {
      await context.close()
    }
  },
)
for (const [who, o, zoom, wider] of [
  ['a phone at 200 % turned on its side', sidewaysAt(390, 844), 2, { width: 844, height: 390 }],
  ['a window at 400 % widened', { viewport: { width: 700, height: 900 }, dpr: 2 }, 4, { width: 1400, height: 900 }],
])
  for (const display of ['translation', 'original'])
    await check(
      `resize: ${who}, the reader's zoom kept, the ${display} alone: what the wider pane shows is drawn at the screen's own pixels, the page and its formulas (s1-columns, ${browserName})`,
      async () => {
        const { page, context, errors } = await pastCap(o, zoom, display)
        const side = SIDE_OF[display]
        try {
          // (at rest first: what the scroll and the zoom still have asked would draw the wider pane's part too)
          await page.waitForTimeout(1500)
          const from = await sharpened(page, side)
          await page.setViewportSize(wider)
          await page.waitForTimeout(300)
          const scale = await page.evaluate(() => window.__c.reader.state().view.scale)
          const out = { from, scale, wider: await sharpened(page, side) }
          assert(!from.coarse && from.pages.length, `not sharp to begin with: ${JSON.stringify(out)}`)
          assert(scale === zoom, `the reader's zoom not kept: ${JSON.stringify(out)}`)
          assert(out.wider.pages.length && !out.wider.coarse, `the part in view left coarse: ${JSON.stringify(out)}`)
          assert(!errors.length, errors.join('; '))
          return out
        } finally {
          await context.close()
        }
      },
    )
await check(
  `resize: a phone zoomed from the page's width to 200 %, the page below out of the view by it, then scrolled to: it is drawn at the screen's own pixels, the page and its formulas (s1-columns, ${browserName})`,
  async () => {
    const { page, context, errors } = await pastCap(sidewaysAt(390, 844), 2)
    try {
      await page.evaluate(() => window.__c.controller.zoomTo('page-width'))
      await page.waitForTimeout(500)
      await page.evaluate(() => document.getElementById('right').scrollTo(0, 0))
      await page.waitForTimeout(500)
      const from = (await coarseIn(page, 'right')).pages.map((p) => p.n)
      await page.evaluate(() => window.__c.controller.zoomTo(2))
      await page.waitForTimeout(500)
      const zoomed = (await coarseIn(page, 'right')).pages.map((p) => p.n)
      await page.evaluate(async () => {
        const c = document.getElementById('right')
        const p = c.querySelector('.axt-slot[data-page-number="2"]')
        while (p.getBoundingClientRect().top > c.getBoundingClientRect().top + 20) {
          const was = c.scrollTop
          c.scrollTop += 200
          await new Promise((r) => requestAnimationFrame(r))
          if (c.scrollTop === was) break
        }
        // (its one formula is by its right edge)
        c.scrollLeft = c.scrollWidth * 0.75
      })
      await page.waitForTimeout(300)
      const out = { from, zoomed, there: await sharpened(page, 'right') }
      assert(
        from.includes(2) && !zoomed.includes(2),
        `page 2 not put out of the view by the zoom: ${JSON.stringify(out)}`,
      )
      assert(
        out.there.pages.some((p) => p.n === 2),
        `page 2 not scrolled to: ${JSON.stringify(out)}`,
      )
      assert(!out.there.coarse && out.there.detailed > 0, `page 2 left coarse: ${JSON.stringify(out)}`)
      assert(!errors.length, errors.join('; '))
      return out
    } finally {
      await context.close()
    }
  },
)

// the page number of each pane is of what is in view, which a pane's height is part of as its scroll is (§17.9)
await check(
  `resize: two panes at 100 %, their window made taller, nothing scrolled: each side's page number is the page the taller pane shows most of (s1-columns, ${browserName})`,
  async () => {
    const { page, context, errors } = await chromeLaid('s1-columns', {}, { viewport: { width: 1400, height: 500 } })
    try {
      await page.evaluate(() => window.__c.controller.setDisplay('bilingual'))
      await page.waitForTimeout(400)
      await page.evaluate(() => window.__c.controller.zoomTo(1))
      await page.waitForTimeout(500)
      await page.evaluate(() => {
        const c = document.getElementById('right')
        c.dispatchEvent(new WheelEvent('wheel', { deltaY: 1, bubbles: true }))
        c.scrollTop = 740
      })
      await page.waitForTimeout(1500)
      const read = () =>
        page.evaluate(() => {
          const { left, right } = window.__c.reader.state().view.sides
          return {
            left: left.page,
            right: right.page,
            at: ['left', 'right'].map((id) => document.getElementById(id).scrollTop),
          }
        })
      const out = { from: await read() }
      await page.setViewportSize({ width: 1400, height: 950 })
      await page.waitForTimeout(1000)
      out.taller = await read()
      assert(out.from.left === 1 && out.from.right === 1, `not on page 1 to begin with: ${JSON.stringify(out)}`)
      assert(
        out.taller.left === 2 && out.taller.right === 2,
        `a side's page number left behind: ${JSON.stringify(out)}`,
      )
      assert(!errors.length, errors.join('; '))
      return out
    } finally {
      await context.close()
    }
  },
)

// ---------------------------------------------------------------- the paper's text known wherever the reader is (§6.8)
// The text's width (T) is the extent of the measures of the paper's first page that has a part. A reader who left that page
// before the layer came (a slow link, a quick scroll, a jump from the contents, a place opened at) had none for the visit, and
// every fit was the page's (the lead's trial on staging, 2026-11-30). The layer's code held as the first sight's rows hold it
// (CODE_CHUNK), the pane taken to page 12 of s7-long meanwhile, the code let in, then a turn
/** s7-long opened under a finger at 393 x 760, its parts read as the composer lays their pages (the host page's `lazy`, as the
 *  reader's own typesetter reads them), the layer's code held, the right pane at page `n`'s middle before it comes
 *  (`n` 1: the first page, read where it stands), then the code let in, the layer laid; the layer's objects asked meanwhile,
 *  each by its digest, with its bytes */
async function textOpen(n) {
  const opened = await newPage({ ...sidewaysAt(393, 760), path: 'chrome.html' })
  const { page, context } = opened
  const routes = []
  await context.route(CODE_CHUNK, (route) => {
    routes.push(route)
  })
  const objects = []
  page.on('requestfinished', async (req) => {
    const m = /\/fx\/([0-9a-f]{64})$/.exec(new URL(req.url()).pathname)
    if (!m) return
    const res = await req.response()
    objects.push({ digest: m[1], bytes: res ? (await res.body()).length : 0 })
  })
  await page.evaluate(([name, x]) => window.__c.open(name, x), ['s7-long', { lazy: true }])
  await waitFor(page, () => document.querySelectorAll('#right .page').length >= 24, null, 25_000)
  await page.waitForTimeout(600)
  if (n > 1) {
    await page.evaluate((k) => window.__c.reader.do({ do: 'page', side: 'right', page: k }), n)
    await page.waitForTimeout(400)
    await page.evaluate(() => {
      const c = document.getElementById('right')
      c.scrollTop += c.clientHeight / 2
    })
    await page.waitForTimeout(400)
  }
  const before = await page.evaluate(() => ({ code: window.__c.reader.probe()['at.code'] ?? null }))
  assert(routes.length && before.code === null, `the layer's code not held: ${JSON.stringify(before)}`)
  await context.unroute(CODE_CHUNK)
  for (const r of routes) await r.continue()
  await waitFor(page, () => (window.__c.reader?.probe().laidPages ?? 0) > 0, null, 25_000)
  await page.waitForTimeout(1200)
  const head = JSON.parse(readFileSync(join(fixtures['s7-long'].bundle, 'head.json'), 'utf8'))
  return { ...opened, objects, firstPart: head.parts.find(Boolean) }
}
await check(
  `text: the display changed there and back while the paper is made (its parts held, its text's width unknown: the page's fit), one side each time: the first display after the width is known lands at the text's fit, where the reader chose no zoom; a fit chosen meanwhile stands (s7-long, ${browserName})`,
  async () => {
    const t = textOf('s7-long')
    const put = async (page, d) => {
      await page.evaluate((x) => window.__c.controller.setDisplay(x), d)
      await page.waitForTimeout(500)
      return zoomLook(page)
    }
    const out = {}
    for (const chosen of [null, 'page-width']) {
      const { page, context, errors } = await newPage({ ...sidewaysAt(393, 760), path: 'chrome.html' })
      const { parts } = JSON.parse(readFileSync(join(fixtures['s7-long'].bundle, 'head.json'), 'utf8'))
      const routes = []
      const part = (url) => parts.some((digest) => digest && url.pathname.endsWith(`/fx/${digest}`))
      await context.route(part, (route) => {
        routes.push(route)
      })
      try {
        await page.evaluate(([name, x]) => window.__c.open(name, x), ['s7-long', { lazy: true }])
        await waitFor(page, () => document.querySelectorAll('#right .page').length >= 24, null, 25_000)
        await page.waitForTimeout(400)
        await put(page, 'translation')
        if (chosen) await page.evaluate((z) => window.__c.controller.zoomTo(z), chosen)
        const seen = [await put(page, 'original'), await put(page, 'translation')]
        const held = { seen, known: await page.evaluate(() => window.__c.reader.probe()['at.text'] ?? null) }
        await context.unroute(part)
        for (const r of routes) await r.continue()
        await waitFor(page, () => window.__c.reader.probe()['at.text'] != null)
        const after = [await put(page, 'original'), await put(page, 'translation')]
        out[chosen ?? 'none'] = { held, after }
        const says = JSON.stringify(out)
        const zoom = chosen ?? 'text-width'
        const pageFit = (v) => (v.pane - 40) / (t.pageW * (96 / 72))
        const want = (v) => (chosen ? pageFit(v) : fitRule(v.pane, t.pageW, t.block[1] - t.block[0]))
        assert(routes.length && held.known === null, `the text's width known early: ${says}`)
        assert(
          held.seen.every((v) => v.zoom === zoom && Math.abs(v.scale - pageFit(v)) < 0.002),
          `not the page's fit while the text is unknown: ${says}`,
        )
        assert(
          after.every((v) => v.zoom === zoom && Math.abs(v.scale - want(v)) < 0.002),
          `not at its fit once the text is known: ${says}`,
        )
        assert(!errors.length, errors.join('; '))
      } finally {
        await context.close()
      }
    }
    return out
  },
)
await check(
  `text: a reader who left the first page before the layer came (its code held, the pane at page 12, then let in) has the paper's text width at the next fit: a phone turned 393 x 760 to 734 x 340 and back lands at the text's fit, in two panes and in one (s7-long, ${browserName})`,
  async () => {
    const { page, context, errors, objects, firstPart } = await textOpen(12)
    try {
      const t = textOf('s7-long')
      const fit = (v) => Math.round(fitRule(v.right, t.pageW, t.block[1] - t.block[0]) * 10000) / 10000
      const known = await page.evaluate(() => window.__c.reader.probe()['at.text'] ?? null)
      const at = (await sidewaysLook(page)).at.right
      await page.setViewportSize({ width: 734, height: SIDEWAYS_H })
      await page.waitForTimeout(900)
      const turned = await sidewaysLook(page)
      await page.setViewportSize({ width: 393, height: 760 })
      await page.waitForTimeout(900)
      const back = await sidewaysLook(page)
      const out = {
        known,
        at,
        turned: { scale: turned.scale, zoom: turned.zoom, fit: fit(turned), at: turned.at.right },
        back: { scale: back.scale, zoom: back.zoom, fit: fit(back), at: back.at.right },
        firstPartAsked: objects.filter((o) => o.digest === firstPart).length,
      }
      assert(at && at.page >= 12, `not past page 12 ${JSON.stringify(out)}`)
      assert(twoPanes(turned) && oneOfTranslation(back), `the panes ${JSON.stringify(out)}`)
      assert(
        turned.zoom === 'text-width' && Math.abs(turned.scale - fit(turned)) <= 0.002,
        `turned: not the text's fit ${JSON.stringify(out)}`,
      )
      assert(
        back.zoom === 'text-width' && Math.abs(back.scale - fit(back)) <= 0.002,
        `back: not the text's fit ${JSON.stringify(out)}`,
      )
      assert(!errors.length, errors.join('; '))
      return out
    } finally {
      await context.close()
    }
  },
)
await check(
  `text: what the paper's text width costs at the open, the layer's objects asked and their bytes: an open that stays at the first page and one that left it before the layer came (a reading; s7-long, ${browserName})`,
  async () => {
    const out = {}
    for (const [where, n] of [
      ['stays', 1],
      ['left', 12],
    ]) {
      const { context, errors, objects, firstPart } = await textOpen(n)
      try {
        const digests = new Set(objects.map((o) => o.digest))
        out[where] = {
          asked: objects.length,
          distinct: digests.size,
          bytes: objects.reduce((a, o) => a + o.bytes, 0),
          firstPart: objects.filter((o) => o.digest === firstPart).map((o) => o.bytes),
        }
        assert(!errors.length, errors.join('; '))
      } finally {
        await context.close()
      }
    }
    return out
  },
)

if (browserName === 'chromium')
  await check(
    `sideways: a pointer that changes while the reader is open is followed: a mouse's window of 734 x 340 shows the translation alone, given a touch screen (its primary pointer coarse) the two panes at the line it read, the mouse again the translation alone at that line (s7-long; Chromium: CDP's touch emulation, the suites' one way to change the pointer of an open page)`,
    async () => {
      const { page, context, errors } = await chromeLaid('s7-long', {}, sidewaysAt(734, SIDEWAYS_H, false))
      try {
        const cdp = await context.newCDPSession(page)
        await sidewaysAtPage(page, 12)
        const mouse = await sidewaysLook(page)
        await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 })
        await page.waitForTimeout(900)
        const finger = await sidewaysLook(page)
        await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: false })
        await page.waitForTimeout(900)
        const again = await sidewaysLook(page)
        const out = { mouse, finger, again }
        assert(!mouse.coarse && oneOfTranslation(mouse) && mouse.at.right, `a mouse ${JSON.stringify(out)}`)
        assert(finger.coarse && twoPanes(finger), `a finger: not two panes ${JSON.stringify(out)}`)
        assert(
          samePlace(mouse.at.right, finger.at.right) && samePlace(finger.at.right, finger.at.left),
          `a finger: not the place read ${JSON.stringify(out)}`,
        )
        assert(
          !again.coarse && oneOfTranslation(again) && samePlace(mouse.at.right, again.at.right),
          `the mouse again ${JSON.stringify(out)}`,
        )
        assert(!errors.length, errors.join('; '))
        return out
      } finally {
        await context.close()
      }
    },
  )

/** the bar's faces a row lays it in besides the runner's own, the same on every runner (hosted CI's Linux faces had run the
 *  id 3.7 px wider than macOS's and set it 0.6 px off the bar's middle, so that the row was red on one runner alone): `wide`, a
 *  face wider than any runner's sans serif (the generic monospace, about 0.6 em a figure in every system's), there before the
 *  bar is drawn; `late`, the same face set once the bar is drawn, as a face that arrives after the first paint (the website's
 *  served faces); `deep`, a title whose line reaches 8 px further below its baseline than the id's (a face of a deeper
 *  descent, as a fallback face for one character of the title gives it), stood in by a padding under the title */
const BAR_FACES = {
  wide: 'header.bar { font-family: monospace; }',
  late: 'header.bar { font-family: monospace; }',
  deep: 'header.bar [data-title] { padding-block-end: 8px; }',
}
/** chromeLaid with the bar in face `face` (BAR_FACES; null: the runner's own) */
async function barLaidIn(face, name, parts, page0) {
  if (!face || face === 'late') {
    const opened = await chromeLaid(name, parts, page0)
    if (face) {
      await opened.page.addStyleTag({ content: BAR_FACES[face] })
      await opened.page.waitForTimeout(200)
    }
    return opened
  }
  const opened = await newPage({ ...page0, path: 'chrome.html' })
  await opened.page.addStyleTag({ content: BAR_FACES[face] })
  await opened.page.evaluate(([n, x]) => window.__c.open(n, x), [name, parts])
  await waitFor(opened.page, () => (window.__c.reader?.probe().laidPages ?? 0) > 0, null, 25_000)
  return opened
}
/** where the paper's id runs past its own box (the title's box, which holds the title and the id): px past its content edge,
 *  its margin box's, 0 where it is within it or not drawn */
const idPast = (page) =>
  page.evaluate(() => {
    const id = document.querySelector('header.bar [data-arxiv]'),
      own = id?.parentElement
    // (drawn: an id the lead cannot hold keeps its box, unseen)
    if (!id || !own || !id.getClientRects().length || getComputedStyle(id).visibility === 'hidden') return 0
    const r = id.getBoundingClientRect(),
      b = own.getBoundingClientRect()
    const end = r.right + Number.parseFloat(getComputedStyle(id).marginRight),
      room = b.right - Number.parseFloat(getComputedStyle(own).paddingInlineEnd)
    return Math.max(0, Math.round((end - room) * 10) / 10)
  })
await check(
  `sideways: every target of the bar under a finger at 720, 734, 839 and 852 x 340, where it holds more than at a phone's upright width, in the runner's faces and in the row's own (a wider face, there before the bar is drawn and after it; a title's line deeper below its baseline), is 44 x 44 or more, none drawn over another, none outside the window, the paper's id within its own box (${browserName})`,
  async () => {
    const rows = {},
      wrong = []
    for (const face of [null, ...Object.keys(BAR_FACES)])
      for (const width of [720, 734, 839, 852]) {
        const { page, context, errors } = await barLaidIn(face, 's5-links', SITE_PARTS, sidewaysAt(width))
        const at = face ? `${face} ${width}` : `${width}`
        try {
          const b = await barDrawn(page)
          const past = await idPast(page)
          if (past > 0) wrong.push(`${at}: the id ${past} px past its box`)
          // (the switch of three: its middle segment 40 across, its drawing, the segments touching: no hit area grows past a
          // neighbour, §6.1)
          const middle = (await page.evaluate(() => window.__c.words('zh-CN'))).bilingual
          rows[at] = b.controls.map((c) => `${c.name} ${c.box.join(',')} hit ${c.hit?.join(',')}`)
          for (const c of under44(b.controls, { [middle]: 40 }))
            wrong.push(`${at}: ${c.name} hit ${JSON.stringify(c.hit)}`)
          for (const c of b.controls)
            if (c.box[0] < 0 || c.box[0] + c.box[2] > width) wrong.push(`${at}: ${c.name} outside ${c.box}`)
          for (const [i, a] of b.controls.entries())
            for (const c of b.controls.slice(i + 1))
              if (
                a.box[0] < c.box[0] + c.box[2] &&
                c.box[0] < a.box[0] + a.box[2] &&
                a.box[1] < c.box[1] + c.box[3] &&
                c.box[1] < a.box[1] + a.box[3]
              )
                wrong.push(`${at}: ${a.name} over ${c.name}`)
          if (b.over > 0) wrong.push(`${at}: the bar overflows by ${b.over}`)
          assert(!errors.length, errors.join('; '))
        } finally {
          await context.close()
        }
      }
    assert(!wrong.length, `${wrong.join('; ')} ${JSON.stringify(rows)}`)
    return rows
  },
)

/** the bar's controls as they take room: each one's margin box (a link of the id's dress reaches 4 px into the spacing beside
 *  it under a mouse by its negative margins, for its hover's fill: by design, §6.1), the paper's id past its box, the bar's
 *  overflow; read once it has stood still for two frames */
const barRoom = (page) =>
  page.evaluate(async () => {
    const frames = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(() => r())))
    const read = () => {
      const bar = document.querySelector('header.bar')
      const controls = [...bar.querySelectorAll('a[href], button, [role="radio"]')]
        .filter((el) => {
          const r = el.getBoundingClientRect(),
            cs = getComputedStyle(el)
          return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && Number(cs.opacity) > 0
        })
        .map((el) => {
          const r = el.getBoundingClientRect(),
            cs = getComputedStyle(el),
            m = (p) => Number.parseFloat(cs[p]) || 0
          return {
            name: el.getAttribute('aria-label') || el.dataset.host || el.textContent.trim().slice(0, 24) || el.tagName,
            box: [r.left - m('marginLeft'), r.top, r.width + m('marginLeft') + m('marginRight'), r.height].map(
              (v) => Math.round(v * 100) / 100,
            ),
          }
        })
      const id = bar.querySelector('[data-arxiv]'),
        own = id?.parentElement
      // (drawn: an id the lead cannot hold keeps its box, unseen)
      const shown = !!id?.getClientRects().length && getComputedStyle(id).visibility !== 'hidden'
      let past = 0
      if (id && own && shown) {
        const end = id.getBoundingClientRect().right + Number.parseFloat(getComputedStyle(id).marginRight),
          room = own.getBoundingClientRect().right - Number.parseFloat(getComputedStyle(own).paddingInlineEnd)
        past = Math.max(0, Math.round((end - room) * 100) / 100)
      }
      return {
        controls,
        past,
        over: bar.scrollWidth - bar.clientWidth,
        id: shown,
        mark: own?.getAttribute('data-cramped') ?? null,
      }
    }
    let last = ''
    for (let i = 0; i < 6; i++) {
      await frames()
      const now = JSON.stringify(read())
      if (now === last) return JSON.parse(now)
      last = now
    }
    return { ...JSON.parse(last), moving: true }
  })
// (one page a pointer and a face, resized width by width. Under a mouse from 340 px: below it the website's parts, its way
// home in the lead and its share in the trail beside the zoom's value, leave the lead less room than its two buttons, which run
// over the switch's first segment at 320 to 336 px; no title and no id stands there to yield, and what leaves the bar there is
// not this row's rule)
await check(
  `finger: the bar at every fourth width from 320 to 1400 px under a finger and from 340 px under a mouse, in the runner's faces and a wider one (the website's parts): no control drawn over another or out of the window, the paper's id within its own box, the bar not overflowing (${browserName})`,
  async () => {
    const out = {},
      wrong = []
    for (const touch of [true, false])
      for (const face of [null, 'wide']) {
        const who = `${touch ? 'finger' : 'mouse'}${face ? ` ${face}` : ''}`
        const { page, context, errors } = await barLaidIn(face, 's5-links', SITE_PARTS, sidewaysAt(1400, 600, touch))
        try {
          await asTheSite(page)
          let shown = 0,
            widths = 0
          for (let width = touch ? 320 : 340; width <= 1400; width += 4) {
            await page.setViewportSize({ width, height: 600 })
            const b = await barRoom(page)
            widths++
            if (b.id) shown++
            if (b.moving) wrong.push(`${who} ${width}: still moving`)
            if (b.past > 0) wrong.push(`${who} ${width}: the id ${b.past} px past its box`)
            if (b.over > 0) wrong.push(`${who} ${width}: the bar overflows by ${b.over}`)
            // (the title's mark, where set, the value hosts' sheets have met since it was first rendered)
            if (b.mark !== null && b.mark !== 'true') wrong.push(`${who} ${width}: the title's mark is "${b.mark}"`)
            for (const c of b.controls)
              if (c.box[0] < -0.01 || c.box[0] + c.box[2] > width + 0.01)
                wrong.push(`${who} ${width}: ${c.name} outside ${c.box}`)
            for (const [i, a] of b.controls.entries())
              for (const c of b.controls.slice(i + 1))
                if (
                  a.box[0] < c.box[0] + c.box[2] - 0.01 &&
                  c.box[0] < a.box[0] + a.box[2] - 0.01 &&
                  a.box[1] < c.box[1] + c.box[3] - 0.01 &&
                  c.box[1] < a.box[1] + a.box[3] - 0.01
                )
                  wrong.push(`${who} ${width}: ${a.name} over ${c.name} ${a.box} ${c.box}`)
          }
          out[who] = { widths, id: shown }
          assert(!errors.length, errors.join('; '))
        } finally {
          await context.close()
        }
      }
    // (each pointer and face, each kind of fault: at how many widths, from which to which, the first one whole)
    const by = {}
    for (const w of wrong) {
      const [, who, width, what] = /^(\D+) (\d+): (.*)$/.exec(w) ?? []
      const kind = `${who}: ${what.replace(/[\d.,]+/g, '#')}`
      by[kind] ??= { n: 0, from: Infinity, to: 0, first: w }
      const s = by[kind]
      s.n++
      s.from = Math.min(s.from, Number(width))
      s.to = Math.max(s.to, Number(width))
    }
    assert(!wrong.length, `${JSON.stringify(by)} ${JSON.stringify(out)}`)
    return out
  },
)

// (the window's errors, read in every engine as every page's are, through what changes the chrome's sizes, step by step, the
// step that raised one named: a ResizeObserver loop is a notice the browser could not deliver in its frame, told on the window,
// which a callback raises that changes a box no deeper than the boxes its delivery reported, or that begins an observation
// inside a delivery (§5). Every 40th width crosses each width the chrome changes at, both ways (the narrow window's 720 and
// 840, the bar's 900, 500, 400 and 360, where the id leaves, where a capsule's words wrap); one page a pointer, each host's
// rule under one of them: the row is the hosted job's to hold within its time)
const OBSERVER_STEP = 40
await check(
  `observers: no ResizeObserver loop on the window under a finger by the extension's rule and under a mouse by the website's: the open at a phone's width, every 40th width from 320 to 1400 px and back, the narrow change in one step both ways, a phone turned from 393 x 760 to 734 x 340 and back, the contents opened and closed narrow and wide, the paper's id alone widened past its room and narrowed again, a capsule's long words under a window narrowed and widened (${browserName})`,
  async () => {
    const out = {},
      wrong = []
    for (const [touch, host, parts] of [
      [true, 'extension', { ui: 'zh-CN' }],
      [false, 'website', SITE_PARTS],
    ]) {
      const who = `${touch ? 'finger' : 'mouse'}, ${host}`
      const { page, context, errors } = await chromeLaid('s5-links', parts, sidewaysAt(393, 760, touch))
      let steps = 0,
        told = 0
      const step = async (what, act) => {
        await act()
        await frames(page, 3)
        steps++
        if (errors.length > told) wrong.push({ who, what, errors: errors.slice(told) })
        told = errors.length
      }
      const size = (width, height) => page.setViewportSize({ width, height })
      const contents = () => page.locator('button[aria-controls="axt-contents"]').click()
      const cramped = () => page.evaluate(() => !!document.querySelector('header.bar .paper-title[data-cramped]'))
      // (the id alone widened, as a face of its own that comes late widens it, and narrowed again)
      const idWider = (on) =>
        page.evaluate((on) => {
          document.getElementById('axt-id-wider')?.remove()
          if (on)
            document.head.append(
              Object.assign(document.createElement('style'), {
                id: 'axt-id-wider',
                textContent: 'header.bar [data-arxiv] { letter-spacing: 4px }',
              }),
            )
        }, on)
      try {
        await step('the open at 393 x 760', () => page.waitForTimeout(300))
        for (let width = 320; width <= 1400; width += OBSERVER_STEP)
          await step(`${width} widening`, () => size(width, 760))
        // (the widest width the id leaves at, narrowing: it last fit one step wider)
        let fits = null
        for (let width = 1400; width >= 320; width -= OBSERVER_STEP) {
          await step(`${width} narrowing`, () => size(width, 760))
          if (fits === null && (await cramped())) fits = width + OBSERVER_STEP
        }
        for (const [width, height] of [
          [1400, 900],
          [393, 760],
          [1400, 900],
        ])
          await step(`one step to ${width} x ${height}`, () => size(width, height))
        for (const [width, height] of [
          [393, 760],
          [734, 340],
          [393, 760],
        ])
          await step(`turned to ${width} x ${height}`, () => size(width, height))
        for (const [width, height] of [
          [393, 760],
          [734, 340],
          [1000, 700],
          [1400, 900],
        ]) {
          await step(`${width} x ${height}`, () => size(width, height))
          await step(`the contents opened at ${width} x ${height}`, contents)
          await step(`the contents closed at ${width} x ${height}`, contents)
        }
        // (at the width the id last fit, the id alone widened past its room: the title's answer is given in a delivery of the
        // id alone, and must change no box it reported, the id's own included; then narrowed again)
        if (fits !== null) {
          // (the page settled first: a frame that reports a shallower box with the id lets the id go in that same delivery)
          await step(`${fits} x 760, where the id last fit`, async () => {
            await size(fits, 760)
            await page.waitForTimeout(1000)
          })
          const shown = !(await cramped())
          await step(`the id alone widened at ${fits} px`, () => idWider(true))
          const left = await cramped()
          await step(`the id alone narrowed again at ${fits} px`, () => idWider(false))
          out[`${who} id`] = { at: fits, shown, left, back: !(await cramped()) }
          if (!shown || !left)
            wrong.push({ who, what: `the id at ${fits} px`, errors: [JSON.stringify(out[`${who} id`])] })
        } else wrong.push({ who, what: 'narrowing', errors: ['the id never left'] })
        // (a capsule whose words wrap at a narrow window and not at a wide one, the window narrowed and widened under it: its
        // motion fits it to the room again, one line or wrapped, as the room changes)
        if (host === 'extension') {
          await step('a long toast at 1400 x 900', () =>
            page.evaluate(() =>
              window.__c.controller.toast({
                words:
                  'Words of our own, long enough to wrap in the capsule at a phone’s width and to stand on one line at a desk’s',
                ms: 120_000,
              }),
            ),
          )
          for (let width = 1400; width >= 320; width -= OBSERVER_STEP)
            await step(`${width} narrowing under the toast`, () => size(width, 900))
          for (let width = 320; width <= 1400; width += OBSERVER_STEP)
            await step(`${width} widening under the toast`, () => size(width, 900))
        }
        await step('at rest', () => page.waitForTimeout(300))
        out[who] = { steps, errors: errors.length }
      } finally {
        await context.close()
      }
    }
    // (by pointer and host: how many steps raised one, the first eight whole)
    const by = {}
    for (const w of wrong) {
      by[w.who] ??= []
      by[w.who].push(`${w.what}: ${w.errors.join('; ')}`)
    }
    for (const k of Object.keys(by)) by[k] = { steps: by[k].length, first: by[k].slice(0, 8) }
    assert(!wrong.length, `${JSON.stringify(by)} ${JSON.stringify(out)}`)
    return out
  },
)

/** a sheet open at the window's foot: its box, how far it scrolls, each row's (a menu's row, a language) reach (scrolled into
 *  view, it stands inside the sheet, every box that scrolls it and the window, the point at its middle its own), and what a tap
 *  in the band above the sheet meets (the dialog itself: its backdrop) */
const sheetReach = (page, id) =>
  page.evaluate((id) => {
    const s = document.getElementById(id)
    const drawn = (el) => {
      const r = el.getBoundingClientRect()
      return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden'
    }
    const rows = [...s.querySelectorAll('.row, [role="option"]')].filter(drawn)
    const out = []
    for (const row of rows) {
      row.scrollIntoView({ block: 'nearest' })
      const r = row.getBoundingClientRect()
      let inside = r.top >= -0.5 && r.bottom <= innerHeight + 0.5
      for (let p = row.parentElement; p && p !== document.body; p = p.parentElement) {
        if (p.scrollHeight <= p.clientHeight + 1) continue
        const b = p.getBoundingClientRect()
        if (r.top < b.top - 0.5 || r.bottom > b.bottom + 0.5) inside = false
      }
      const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)
      out.push(inside && !!hit && row.contains(hit))
    }
    s.scrollTop = 0
    for (const el of s.querySelectorAll('*')) if (el.scrollTop) el.scrollTop = 0
    const b = s.getBoundingClientRect()
    const band = document.elementFromPoint(innerWidth / 2, b.top / 2)
    return {
      box: [b.top, b.height].map(Math.round),
      window: innerHeight,
      scrolls: s.scrollHeight - s.clientHeight,
      rows: rows.length,
      reached: out.filter(Boolean).length,
      backdrop: band === s,
      bandAt: Math.round(b.top / 2),
    }
  }, id)
await check(
  `sideways: in a window 340 px tall under a finger (734 x 340) the options' sheet and the language list's reach every row by scrolling the sheet, and the backdrop above each still takes the tap that closes it (${browserName})`,
  async () => {
    const { page, context, errors } = await chromeLaid('s5-links', SITE_PARTS, sidewaysAt(734))
    try {
      const shut = async (r) => {
        await page.touchscreen.tap(367, r.bandAt)
        await page.waitForTimeout(600)
        return page.evaluate(() => !!document.querySelector('dialog.axt-sheet[open]'))
      }
      await page.locator(await optionsButton(page)).tap()
      await page.waitForTimeout(500)
      const options = await sheetReach(page, 'pop-options')
      const optionsOpen = await shut(options)
      await page.locator(await optionsButton(page)).tap()
      await page.waitForTimeout(500)
      await page.locator('#pop-options .row.narrow-only button').tap()
      await page.waitForTimeout(500)
      const languages = await sheetReach(page, 'pop-options-language')
      const languagesOpen = await shut(languages)
      const out = { options, optionsOpen, languages, languagesOpen }
      for (const [name, r, open] of [
        ['options', options, optionsOpen],
        ['languages', languages, languagesOpen],
      ]) {
        assert(r.rows > 0 && r.reached === r.rows, `${name}: a row out of reach ${JSON.stringify(out)}`)
        assert(r.backdrop && !open, `${name}: the backdrop ${JSON.stringify(out)}`)
      }
      assert(!errors.length, errors.join('; '))
      return out
    } finally {
      await context.close()
    }
  },
)

// (readings, not gates: a phone held sideways under a finger, 734 x 340, on a paper of two columns and one of one. The scale at
// the open (the page's fit: the text not known when the panes first lay the pages, §6.8), after a turn from 393 x 760 (the text's
// fit) and after a double tap on a body paragraph, each with a body line's size (the fixtures' 10 pt) and how many of its lines
// (12 pt apart) a pane's height holds. AXT_SHOTS=<dir>: each step shot there, light and dark, at 734 x 340 and 852 x 393)
if (browserName !== 'firefox')
  for (const [name, at] of [
    ['s1-columns', [150, 572]],
    ['s5-links', [300, 680]],
  ])
    await check(
      `sideways: a phone held sideways under a finger (734 x 340), ${name === 's1-columns' ? 'two columns' : 'one column'}: each pane's width, the scale at the open, after a turn from 393 x 760 and after a double tap on a body paragraph, a body line's size and the lines a pane holds (a reading; ${name}, ${browserName})`,
      async () => {
        const reading = (v, h) => ({
          scale: Math.round(v.scale * 1000) / 10,
          px: Math.round(10 * (96 / 72) * v.scale * 10) / 10,
          lines: Math.round((h / (12 * (96 / 72) * v.scale)) * 10) / 10,
        })
        const opened = await chromeLaid(name, {}, sidewaysAt(734))
        let first
        try {
          await opened.page.waitForTimeout(400)
          const v = await sidewaysView(opened.page)
          const f = await fitView(opened.page)
          first = { panes: [v.left, v.right], height: f.pane.height, open: reading(f, f.pane.height) }
          assert(!opened.errors.length, opened.errors.join('; '))
        } finally {
          await opened.context.close()
        }
        const { page, context, errors } = await chromeLaid(name, {}, sidewaysAt(393, 760))
        const cdp = browserName === 'chromium' ? await context.newCDPSession(page) : null
        try {
          await waitFor(page, () => window.__c.reader.probe()['at.text'] != null)
          await page.setViewportSize({ width: 734, height: SIDEWAYS_H })
          await page.waitForTimeout(900)
          const t = textOf(name)
          const v1 = await fitView(page)
          const k = v1.page.width / t.pageW
          const [x, y] = [v1.page.left + at[0] * k, v1.page.top + (v1.page.height / k - at[1]) * k]
          await doubleTap(page, cdp, x, y)
          await page.waitForTimeout(900)
          const v2 = await fitView(page)
          const out = {
            ...first,
            turned: { ...reading(v1, v1.pane.height), zoom: v1.zoom },
            tapped: { ...reading(v2, v2.pane.height), zoom: v2.zoom, at: [Math.round(x), Math.round(y)] },
          }
          assert(!errors.length, errors.join('; '))
          return out
        } finally {
          await context.close()
        }
      },
    )

if (process.env.AXT_SHOTS && browserName !== 'firefox')
  await check(
    `sideways: shots (a reading; AXT_SHOTS): 734 x 340 and 852 x 393 under a finger, light and dark: the open, turned from 393 x 760, a double tap, the options' sheet, the contents open (s1-columns, ${browserName})`,
    async () => {
      const dir = process.env.AXT_SHOTS
      mkdirSync(dir, { recursive: true })
      const shots = []
      for (const [w, h] of [
        [734, 340],
        [852, 393],
      ])
        for (const scheme of ['light', 'dark']) {
          const tag = `${browserName}-${w}x${h}-${scheme}`
          const shoot = async (page, step) => {
            const file = join(dir, `${tag}-${step}.png`)
            await page.screenshot({ path: file })
            shots.push(file.slice(dir.length + 1))
          }
          const opened = await chromeLaid('s1-columns', SITE_PARTS, sidewaysAt(w, h))
          try {
            await opened.page.emulateMedia({ colorScheme: scheme })
            await opened.page.waitForTimeout(1500)
            await shoot(opened.page, '1-open')
          } finally {
            await opened.context.close()
          }
          const { page, context } = await chromeLaid('s1-columns', SITE_PARTS, sidewaysAt(393, 760))
          const cdp = browserName === 'chromium' ? await context.newCDPSession(page) : null
          try {
            await page.emulateMedia({ colorScheme: scheme })
            await waitFor(page, () => window.__c.reader.probe()['at.text'] != null)
            await page.setViewportSize({ width: w, height: h })
            await page.waitForTimeout(1500)
            await shoot(page, '2-turned')
            const t = textOf('s1-columns')
            const v = await fitView(page)
            const k = v.page.width / t.pageW
            await doubleTap(page, cdp, v.page.left + 150 * k, v.page.top + (v.page.height / k - 572) * k)
            await page.waitForTimeout(1500)
            await shoot(page, '3-tapped')
            await page.locator(await optionsButton(page)).tap()
            await page.waitForTimeout(700)
            await shoot(page, '4-options')
            await page.keyboard.press('Escape')
            await page.waitForTimeout(500)
            await page.locator('header.bar button[aria-controls="axt-contents"]').tap()
            await page.waitForTimeout(1500)
            await shoot(page, '5-contents')
          } finally {
            await context.close()
          }
        }
      return { dir: '(AXT_SHOTS)', shots: shots.length }
    },
  )

// ---------------------------------------------------------------- a card in one language (docs/PDF-READER.md §20.7)
/** the preview open now: each of its segments' translated runs (the laid drawing's SVG text it holds; none: arXiv's drawing),
 *  and whether its crop is the one `window.__pvCrop` holds (`keep`: held from now) */
const pvLang = (page, keep = false) =>
  page.evaluate((k) => {
    const pv = document.querySelector('.axt-pv:not([data-axt-out]):not(.axt-pv-kept)')
    const crop = pv?.querySelector('.axt-pv-crop')
    if (!crop) return null
    const same = crop === window.__pvCrop
    if (k) window.__pvCrop = crop
    return { segs: [...crop.querySelectorAll('.axt-pv-seg')].map((s) => s.querySelectorAll('svg text').length), same }
  }, keep)
const pvLays = (page) =>
  page.evaluate(() => ({ lays: { ...window.__c.lays }, laidPages: window.__c.reader.probe().laidPages }))
const pvLaidOn = (page, n) =>
  page.evaluate((k) => !!document.querySelector(`#right .axt-slot[data-page-number="${k}"] .axt-over`), n)
/** how far a card may show after the same link's card on the line's path, ms: the check's polling (50 ms) and the pointer's
 *  three steps, twice over */
const PV_SAME_MS = 150
await check(
  "previews: a card in one language, a far page (s5-links, figure 2 on page 5 linked from page 1, page 5's translation drawn in a face no other page draws, the stand-in's `late`, at hand): (e) page 5 not laid: the card shows when the same link's card shows with page 5 arXiv's by the rule (`unlaid`: no lay to wait for), within PV_SAME_MS, the original whole, and the hover asks no face and begins no lay of page 5; the next hover the same; (a) page 5 laid by the reader's coming near: the translation whole",
  async () => {
    const shownAt = async (page) => {
      await pvAway(page)
      const c = await pvCentre(page, pvOn('right', 'figure.2', 1))
      const t0 = Date.now()
      await page.mouse.move(c.x, c.y, { steps: 3 })
      return waitFor(
        page,
        () => !!document.querySelector('.axt-pv:not([data-axt-out]):not(.axt-pv-kept)'),
        null,
        4000,
      ).then(
        () => Date.now() - t0,
        () => null,
      )
    }
    const base = await chromeLaid('s5-links', { ui: 'zh-CN', unlaid: [5] })
    let today = null
    try {
      await waitFor(base.page, () => window.__c.reader.probe().rows === 'complete', null, 25_000)
      today = await shownAt(base.page)
    } finally {
      await base.context.close()
    }
    lateFace.asked = 0
    lateFace.hold = null
    const { page, context, errors } = await chromeLaid('s5-links', { ui: 'zh-CN', late: [5] })
    try {
      await waitFor(page, () => window.__c.reader.probe().rows === 'complete', null, 25_000)
      const ms = await shownAt(page)
      const first = { ...(await pvLang(page)), asked: lateFace.asked, lays: (await pvLays(page)).lays[5] ?? 0 }
      await page.waitForTimeout(1500)
      const second = { ms: await shownAt(page), ...(await pvLang(page)), asked: lateFace.asked }
      await page.waitForTimeout(600)
      second.lays = (await pvLays(page)).lays[5] ?? 0
      // (the reader comes near page 5, which is laid as it comes near, and back)
      await pvAway(page)
      await pvToPage(page, 'right', 5, pvOn('right', 'figure.1', 5))
      await waitFor(page, () => !!document.querySelector('#right .axt-slot[data-page-number="5"] .axt-over'))
      await pvToPage(page, 'right', 1, pvOn('right', 'figure.2', 1))
      await pvHover(page, pvOn('right', 'figure.2', 1), 1200)
      const laid = await pvLang(page)
      assert(!errors.length, errors.join('; '))
      assert(
        today !== null && ms !== null && ms <= today + PV_SAME_MS,
        `(e) shown at ${ms} ms, the line's path ${today}`,
      )
      assert(first?.segs?.length === 1 && first.segs[0] === 0, `(e) not the original whole: ${JSON.stringify(first)}`)
      assert(
        first.asked === 0 && first.lays === 0,
        `(e) the hover asked a face or laid page 5: ${JSON.stringify(first)}`,
      )
      assert(
        second.segs?.[0] === 0 && second.asked === 0 && second.lays === 0 && second.ms <= today + PV_SAME_MS,
        `(e) the next hover: ${JSON.stringify(second)}`,
      )
      assert(
        laid?.segs?.length === 1 && laid.segs[0] > 0,
        `(a) page 5 laid, the card not the translation: ${JSON.stringify(laid)}`,
      )
      return { today, ms, second: second.ms, first: first.segs, laid: laid.segs, asked: lateFace.asked }
    } finally {
      await context.close()
    }
  },
)
await check(
  "previews: a card in one language, a target over two pages (s6-seams, section 3's window from page 2 onto page 3, linked from page 1; the rows of the units page 3 alone holds held back 12 s): (b) one page's translation not arrived, the card is the original whole, no translated run in any part; (c) the rows arriving while that card is open leave it as it is; a new hover shows the translation in both parts",
  async () => {
    const seg = indexOf['s6-seams'].seg
    modes[seg] = { kind: 'late-page', page: 3, after: 12_000 }
    try {
      const { page, context, errors } = await chromeLaid('s6-seams', { ui: 'zh-CN' })
      try {
        await pvHover(page, pvSel('right', 'section.3'), 1500)
        const held = {
          shown: await pvLang(page, true),
          rows: await page.evaluate(() => window.__c.reader.probe().rows),
        }
        // (the pointer kept on the link while the rest of the rows come)
        await waitFor(page, () => window.__c.reader.probe().rows === 'complete', null, 25_000)
        await page.waitForTimeout(1500)
        const open = await pvLang(page)
        await pvHover(page, pvSel('right', 'section.3'), 1500)
        const again = await pvLang(page)
        assert(!errors.length, errors.join('; '))
        assert(held.rows !== 'complete', `the rows not held: ${JSON.stringify(held)}`)
        assert(
          held.shown?.segs.length === 2 && held.shown.segs.every((n) => n === 0),
          `(b) the card not the original whole: ${JSON.stringify(held)}`,
        )
        assert(
          open?.same && JSON.stringify(open.segs) === JSON.stringify(held.shown.segs),
          `(c) the open card changed: ${JSON.stringify({ held, open })}`,
        )
        assert(
          again?.segs.length === 2 && again.segs.every((n) => n > 0),
          `(c) the next hover not the translation: ${JSON.stringify(again)}`,
        )
        return { held: held.shown.segs, open: open.segs, again: again.segs }
      } finally {
        await context.close()
      }
    } finally {
      delete modes[seg]
    }
  },
)

// ---------------------------------------------------------------- the glance (docs/PDF-READER.md §8.2): a cold open's pages before the layer's
/** what a reader sees of the right pane's pages, in the page: `went`, what stands on each page in view, frame by
 *  frame where it changes, a glance's text (G), else a final page's (F), else neither (O) */
const glanceWatch = () => {
  const now = () => {
    const pane = document.querySelector('#right')
    const box = pane?.getBoundingClientRect()
    if (!box?.width) return {}
    const text = (svg) => !!svg.querySelector('text')
    return Object.fromEntries(
      [...pane.querySelectorAll('.axt-slot')].flatMap((p) => {
        const r = p.getBoundingClientRect()
        if (Math.min(r.bottom, box.bottom) - Math.max(r.top, box.top) < 40) return []
        const glance = [...p.querySelectorAll('[data-axt-glance] svg')].some(text)
        const final = [...p.querySelectorAll('.axt-over > svg')].some(text)
        return [[p.dataset.pageNumber, glance ? 'G' : final ? 'F' : 'O']]
      }),
    )
  }
  window.__glance = { went: {} }
  const tick = () => {
    for (const [n, x] of Object.entries(now())) {
      window.__glance.went[n] ??= []
      if (window.__glance.went[n].at(-1) !== x) window.__glance.went[n].push(x)
    }
    requestAnimationFrame(tick)
  }
  tick()
}
/** what a check does with the pages watched so: what was seen and asked, a page waited for, a page turned to */
const glanceHands = (page) => {
  const seen = () =>
    page.evaluate(() => ({
      went: window.__glance.went,
      asks: window.__c.asks,
    }))
  const shows = (n, x) =>
    waitFor(page, ([p, want]) => window.__glance.went[p]?.at(-1) === want, [n, x]).catch(async () => {
      throw new Error(`page ${n} not ${x}: ${JSON.stringify(await seen())}`)
    })
  /** the right pane turned by the wheel until page `n`'s top is at its own */
  const turnTo = async (n) => {
    const off = () =>
      page.evaluate((k) => {
        const pane = document.querySelector('#right')
        const box = pane.getBoundingClientRect()
        const { top } = pane.querySelector(`.axt-slot[data-page-number="${k}"]`).getBoundingClientRect()
        return { by: top - box.top, x: box.left + box.width / 2, y: box.top + box.height / 2 }
      }, n)
    const { by, x, y } = await off()
    await page.mouse.move(x, y)
    await page.mouse.wheel(0, by)
    const until = Date.now() + 15_000
    while (Math.abs((await off()).by) > 2) {
      assert(Date.now() < until, `the wheel left page ${n} at ${(await off()).by}`)
      await page.waitForTimeout(50)
    }
  }
  return { seen, shows, turnTo }
}
/** page-side: what is selected of page `n`'s glance, left as it is. `picked`: its words; `layers`: the text layers of the page a reader can
 *  reach; `off`: how far the ends of the painted selection stand from those of the drawn letters it is of, in their height, `line`: whether
 *  it is on their line */
const glancePicked = (n) => {
  const slot = document.querySelector(`#right .axt-slot[data-page-number="${n}"]`)
  const bare = (s) => s.replace(/\s/g, '')
  const picked = String(getSelection())
  const layers = [...slot.querySelectorAll('.textLayer')].filter((t) => t.checkVisibility()).length
  const text = [...slot.querySelectorAll('[data-axt-glance] > svg text')].find(
    (t) => bare(picked) && bare(t.textContent).includes(bare(picked)),
  )
  const path = slot.querySelector('.axt-sel > path')?.getBoundingClientRect()
  if (!text || !path) return { picked, layers, paint: null }
  const places = [...text.textContent].flatMap((c, i) => (c.trim() ? [i] : []))
  const from = bare(text.textContent).indexOf(bare(picked))
  const m = text.getScreenCTM()
  const [a, b] = [places[from], places[from + bare(picked).length - 1]].map((i) => {
    const { x, y, width, height } = text.getExtentOfChar(i)
    return { x0: m.a * x + m.e, x1: m.a * (x + width) + m.e, y: m.d * (y + height / 2) + m.f, h: m.d * height }
  })
  const off = Math.max(Math.abs(path.left - a.x0), Math.abs(path.right - b.x1)) / a.h
  const line = path.top < a.y && path.bottom > a.y && path.height < 2 * a.h
  return { picked, layers, paint: { off: Math.round(off * 1000) / 1000, line } }
}
/** page-side: all the words of page `n`'s glance as they are copied, each stretch of white one blank, and the lines drawn whose letters are not
 *  in them (`unsaid`). What was selected is no more */
const glanceCopied = (n) => {
  const over = document.querySelector(`#right .axt-slot[data-page-number="${n}"] [data-axt-glance]`)
  getSelection().selectAllChildren(over.querySelector(':scope > .textLayer'))
  const copied = String(getSelection()).replace(/\s+/g, ' ').trim()
  getSelection().removeAllRanges()
  const bare = (s) => s.replace(/\s/g, '')
  const lines = [...over.querySelectorAll(':scope > svg text')].map((t) => bare(t.textContent))
  return { copied, unsaid: lines.filter((t) => !bare(copied).includes(t)) }
}
for (const [where, page0, phone] of [
  ['a desktop window, side by side', { viewport: { width: 1280, height: 900 } }, false],
  ["an upright phone's, the original until its reader asks for the translation", PHONE, true],
])
  await check(
    `glance: a cold open in ${where}: page 1's before the layer and page 2's as the wheel turns to it, each asked once; both pages' final ones take their place with no step back to arXiv's, and none comes again over a final page as its reader looks at the original and returns (s7-long, our own stand-in faces, the host's translations its own; order and content alone, no time)`,
    async () => {
      const seg = indexOf['s7-long'].seg
      const cold = { kind: 'not-opened', prepareMs: Number.POSITIVE_INFINITY }
      modes[seg] = cold
      standIn = { plan: () => 'file', log: [] }
      try {
        const { page, context, errors } = await newPage({ ...page0, path: 'chrome.html' })
        const { seen, shows, turnTo } = glanceHands(page)
        const display = () => page.evaluate(() => window.__c.reader.state().view.display)
        const press = async (what) => {
          const name = await page.evaluate((k) => window.__c.words('en')[k], what)
          await page.locator(`.seg.display [role="radio"][aria-label="${name}"]`)[phone ? 'tap' : 'click']()
          await waitFor(page, (k) => window.__c.reader.state().view.display === k, what)
        }
        /** pages 1 and 2 asked once each, and no page twice */
        const once = (asks) => {
          const each = [1, 2].map((n) => asks.filter((x) => x === n).length)
          assert(each.every((k) => k === 1) && new Set(asks).size === asks.length, `not each page once: ${asks}`)
        }
        // (the translation's pane out of the original's display as the website's sheet takes it out, web/src/v2/reader.css: at no
        // width, its slots still near)
        await page.addStyleTag({
          content:
            ':root body[data-axt-pdf-mode="original"] .pane[data-side="right"] { display: block; position: absolute; inset-block: 0; inline-size: 0; visibility: hidden }',
        })
        await page.evaluate(() => window.__c.open('s7-long', { site: true, narrow: 'shown', glance: true }))
        await page.evaluate(glanceWatch)
        const back = phone ? 'translation' : 'bilingual'
        if (phone) {
          // (a page drawn and a while on it: the original held there, nothing asked)
          await waitFor(page, () => {
            const probe = window.__c.reader?.probe() ?? {}
            return probe['at.leftDrawn'] !== undefined || probe['at.rightDrawn'] !== undefined
          })
          await page.waitForTimeout(1500)
          const [at, { asks }] = [await display(), await seen()]
          assert(at === 'original' && !asks.length, `untouched: ${JSON.stringify({ at, asks })}`)
          await press(back)
        }
        await shows(1, 'G')
        await turnTo(2)
        await shows(2, 'G')
        cold.prepareMs = 0
        await shows(2, 'F')
        await turnTo(1)
        await shows(1, 'F')
        await turnTo(2)
        await shows(2, 'F')
        const first = await seen()
        once(first.asks)
        assert(
          [1, 2].every((n) => /^O?GF$/.test(first.went[n].join(''))),
          `a step back: ${JSON.stringify(first.went)}`,
        )
        await press('original')
        // (a while out of sight: the final page stays in its slot, and is there in the first frame of the return)
        await page.waitForTimeout(500)
        await page.evaluate(() => {
          window.__glance.went = {}
        })
        await press(back)
        await shows(2, 'F')
        await page.waitForTimeout(500)
        const { went, asks } = await seen()
        assert(went[2]?.join('') === 'F', `page 2 not final all through the return: ${JSON.stringify(went)}`)
        assert(!Object.values(went).flat().includes('G'), `a glance over a page read: ${JSON.stringify(went)}`)
        once(asks)
        assert(asks.length === first.asks.length, `asked after the layer: ${asks}`)
        const other = errors.filter((e) => !/status of 404/.test(e))
        await context.close()
        assert(!other.length, other.join('; '))
        return { asks, went: first.went, back: went }
      } finally {
        delete modes[seg]
        standIn = null
      }
    },
  )

await check(
  "glance: words selected of it stay as they are while its page's final version comes, under the hand and after it, and find has them once; let go, the final page takes its place (s7-long)",
  async () => {
    const seg = indexOf['s7-long'].seg
    const cold = { kind: 'not-opened', prepareMs: Number.POSITIVE_INFINITY }
    modes[seg] = cold
    standIn = { plan: () => 'file', log: [] }
    try {
      const { page, context, errors } = await newPage({ viewport: { width: 1280, height: 900 }, path: 'chrome.html' })
      const { shows } = glanceHands(page)
      await page.evaluate(() => window.__c.open('s7-long', { site: true, narrow: 'shown', glance: true }))
      await page.evaluate(glanceWatch)
      await shows(1, 'G')
      await waitFor(page, () => !!document.querySelector('#right [data-axt-glance] > .textLayer'))
      const [from, to] = await page.evaluate(() => {
        const view = document.querySelector('#right').getBoundingClientRect()
        const drawn = [...document.querySelectorAll('#right [data-axt-glance] > svg text')].filter((t) => {
          const b = t.getBoundingClientRect()
          return t.textContent.trim().length > 30 && b.top > view.top + 20 && b.bottom < view.bottom - 20
        })
        const b = drawn[0].getBoundingClientRect()
        const [y, w] = [(b.top + b.bottom) / 2, b.width]
        return [
          [b.left + 0.2 * w, y],
          [b.left + 0.7 * w, y],
        ]
      })
      await page.mouse.move(...from)
      await page.mouse.down()
      await page.mouse.move(...to, { steps: 6 })
      await frames(page)
      const now = async () => [
        await page.evaluate(() => window.__glance.went[1].at(-1)),
        await page.evaluate(glancePicked, 1),
      ]
      const first = await now()
      cold.prepareMs = 0
      // (the final version is in: the page after it, which nobody holds, has its own)
      await waitFor(
        page,
        () => !!document.querySelector('#right .axt-slot[data-page-number="2"] .axt-slot-view > .axt-over'),
      )
      await page.waitForTimeout(1000)
      const held = await now()
      await page.mouse.up()
      await page.waitForTimeout(500)
      const kept = await now()
      const found = await page.evaluate(
        (words) => {
          getSelection().collapse(document.querySelector('#right [data-axt-glance]'), 0)
          const all = window.find?.(words) ?? null
          const [at, svg] = ['.textLayer', 'svg'].map((q) => !!getSelection().anchorNode?.parentElement?.closest(q))
          return { all, at, svg }
        },
        first[1].picked.slice(0, 6),
      )
      await page.evaluate(() => getSelection().removeAllRanges())
      await shows(1, 'F')
      await context.close()
      const detail = JSON.stringify({ first, held, kept, found })
      assert(first[1].picked.length > 10 && first[1].paint?.off < 0.1 && first[1].layers === 1, detail)
      for (const x of [held, kept]) assert(x[0] === 'G' && x[1].picked === first[1].picked, detail)
      assert(browserName !== 'chromium' || (found.all && found.at && !found.svg), detail)
      const other = errors.filter((e) => !/status of 404/.test(e))
      assert(!other.length, other.join('; '))
      return { picked: first[1].picked.length, paint: first[1].paint, found }
    } finally {
      delete modes[seg]
      standIn = null
    }
  },
)

await check(
  "glance: its words are there to select once the panes stand, whatever moved them: the wheel over either pane, a page gone to, a zoom, another language, and an end no pane's own word tells of (the other pane taken up in the scroll); none are laid while the panes move (s7-long, never a final version)",
  async () => {
    const seg = indexOf['s7-long'].seg
    modes[seg] = { kind: 'cannot', html: false }
    standIn = { plan: () => 'file', log: [] }
    try {
      const { page, context, errors } = await newPage({ viewport: { width: 1280, height: 900 }, path: 'chrome.html' })
      await page.evaluate(() => window.__c.open('s7-long', { site: true, narrow: 'shown', glance: true }))
      await page.evaluate(glanceWatch)
      await glanceHands(page).shows(1, 'G')
      // (each layer as it comes: how long before it a pane last scrolled)
      await page.evaluate(() => {
        let at = Number.NEGATIVE_INFINITY
        for (const id of ['left', 'right'])
          document
            .getElementById(id)
            .addEventListener('scroll', () => (at = performance.now()), { capture: true, passive: true })
        window.__after = []
        new MutationObserver((all) => {
          for (const { addedNodes } of all)
            for (const x of addedNodes)
              if (x.className === 'textLayer' && x.closest('[data-axt-glance]'))
                window.__after.push(performance.now() - at)
        }).observe(document.getElementById('right'), { childList: true, subtree: true })
      })
      /** every page in view read in its glance, its words over it; none of them that were there before (`anew`) */
      const all = (what) =>
        waitFor(page, () => {
          const view = document.querySelector('#right').getBoundingClientRect()
          const slots = [...document.querySelectorAll('#right .axt-slot')].filter((p) => {
            const r = p.getBoundingClientRect()
            return Math.min(r.bottom, view.bottom) - Math.max(r.top, view.top) > 40
          })
          return (
            slots.length > 0 &&
            slots.every((p) => p.querySelector('[data-axt-glance]:not([inert]) > .textLayer:not([data-was])'))
          )
        }).catch(() => {
          throw new Error(`no words after ${what}`)
        })
      const read = () =>
        page.evaluate(() => {
          for (const x of document.querySelectorAll('#right .textLayer')) x.dataset.was = ''
        })
      const over = async (id) => {
        const { x, y } = await page.evaluate((k) => {
          const r = document.getElementById(k).getBoundingClientRect()
          return { x: r.left + r.width / 2, y: r.top + r.height / 2 }
        }, id)
        await page.mouse.move(x, y)
      }
      const wheel = async (id, n) => {
        await over(id)
        for (let i = 0; i < n; i++) {
          await page.mouse.wheel(0, 120)
          await page.waitForTimeout(30)
        }
      }
      const go = (x) => page.evaluate((k) => void window.__c.reader.do(k), x)
      await all('the opening')
      await wheel('right', 40)
      await all('the wheel over the translation')
      await wheel('left', 40)
      await all('the wheel over the original')
      await go({ do: 'page', side: 'right', page: 12 })
      await all('a page gone to')
      await wheel('right', 30)
      await wheel('left', 2)
      await all('the other pane taken up in the scroll')
      await go({ do: 'zoomBy', factor: 1.25 })
      await all('a zoom')
      await read()
      await go({ do: 'set', prefs: { target: 'fr' } })
      await all('another language')
      const after = await page.evaluate(() => window.__after.map(Math.round))
      await context.close()
      assert(after.length >= 6 && after.every((ms) => ms >= 150), `laid as the panes moved: ${after}`)
      const other = errors.filter((e) => !/status of (404|429)/.test(e))
      assert(!other.length, other.join('; '))
      return { after }
    } finally {
      delete modes[seg]
      standIn = null
    }
  },
)

for (const [where, before] of [
  ['made in this visit', false],
  ['made before it', true],
])
  await check(
    `glance: a layer ${where}, its first pages' translations in and the rest still being made: page 5, turned to meanwhile, is read in its glance, which its final page takes the place of; a page with its translation in is asked nothing (s5-links, our own stand-in faces, the host's translations its own; order and content alone, no time)`,
    async () => {
      const seg = indexOf['s5-links'].seg
      const never = Number.POSITIVE_INFINITY
      const run = { kind: 'not-opened', prepareMs: before ? 0 : never, runningMs: never }
      if (before) run.opened = performance.now()
      modes[seg] = run
      standIn = { plan: () => 'file', log: [] }
      try {
        const { page, context, errors } = await newPage({ viewport: { width: 1280, height: 900 }, path: 'chrome.html' })
        const { seen, shows, turnTo } = glanceHands(page)
        await page.evaluate(() => window.__c.open('s5-links', { site: true, narrow: 'shown', glance: true }))
        await page.evaluate(glanceWatch)
        if (!before) {
          await shows(1, 'G')
          run.prepareMs = 0
        }
        await shows(1, 'F')
        await turnTo(5)
        await shows(5, 'G')
        // (the light over a page that waits passes over no translation)
        const lit = await page.evaluate(() => {
          const marks = document.querySelector('#right .axt-slot[data-page-number="5"] .axt-translating')
          return !!marks?.checkVisibility()
        })
        run.runningMs = 1
        await shows(5, 'F')
        const { went, asks } = await seen()
        const other = errors.filter((e) => !/status of 404/.test(e))
        await context.close()
        assert(/^O?GF$/.test(went[5].join('')), `a step back: ${JSON.stringify(went)}`)
        assert(/^O?G?F$/.test(went[1].join('')) && !lit, `page 1, or the light: ${JSON.stringify({ went, lit })}`)
        assert(asks.filter((n) => n === 1).length === (before ? 0 : 1), `page 1 asked: ${asks}`)
        assert(new Set(asks).size === asks.length && asks.includes(5), `not each page once: ${asks}`)
        assert(!other.length, other.join('; '))
        return { asks, went }
      } finally {
        delete modes[seg]
        standIn = null
      }
    },
  )

/** a paper's document whose layer has nothing to put on page `n`: its head names no part for it, or (`empty`) one that places nothing */
const holedDoc = (seg, n, empty) => {
  const d = docs[seg]
  const put = (kind, o) => {
    const { bytes, digest } = write(kind, o)
    twinObjects.set(`/api/v2/o/p/${seg}/fx/${digest}`, Buffer.from(bytes))
    return { path: `p/${seg}/fx/${digest}`, sha256: digest, bytes: bytes.length }
  }
  const at = (digest, kind) => JSON.parse(readFileSync(join(bundleOf[seg], `${digest}.${kind}`), 'utf8'))
  const head = at(d.layer.catalog.sha256, 'head')
  const part = empty ? put('part', { ...at(head.parts[n - 1], 'part'), flows: [] }).sha256 : null
  const catalog = put('head', { ...head, parts: head.parts.map((x, i) => (i === n - 1 ? part : x)) })
  return { ...d, layer: { ...d.layer, catalog } }
}
for (const [what, hole, empty] of [
  ['1, where its reader opens it, has no part', 1, false],
  ['2, which its reader turns to, has a part that places nothing', 2, true],
])
  await check(
    `glance: a paper made before the visit, whose page ${what}: that page alone is read in its glance, asked once, begun as it comes into view and not before, no word of a wait; the other is final, asked nothing; and once the layer is made again with something for that page, its final page takes the glance's place (s7-long, our own stand-in faces, the host's translations its own)`,
    async () => {
      const seg = indexOf['s7-long'].seg
      const was = docs[seg]
      docs[seg] = holedDoc(seg, hole, empty)
      const again = { kind: 'recatalog' }
      modes[seg] = again
      standIn = { plan: () => 'file', log: [] }
      try {
        const { page, context, errors } = await newPage({ viewport: { width: 1280, height: 600 }, path: 'chrome.html' })
        const { seen, shows, turnTo } = glanceHands(page)
        const begun = () => page.evaluate(() => window.__c.reader.probe()['at.glance.begun'] !== undefined)
        await page.evaluate(() => window.__c.open('s7-long', { site: true, narrow: 'shown', glance: true }))
        await page.evaluate(glanceWatch)
        const early = []
        for (const n of [1, 2]) {
          if (n > 1) await turnTo(n)
          await shows(n, n === hole ? 'G' : 'F')
          await page.waitForTimeout(800)
          early.push(await begun())
        }
        const said = await page.evaluate(() => document.querySelector('.capsule:not([data-out])')?.textContent ?? null)
        await turnTo(hole)
        again.switched = true
        await shows(hole, 'F')
        const { went, asks } = await seen()
        await context.close()
        assert(early.join() === [hole === 1, true].join(), `begun by the page: ${early}`)
        assert(asks.join() === `${hole}` && said === null, `asked ${asks}, told ${said}`)
        assert(/^O?GF$/.test(went[hole].join('')), `a step back: ${JSON.stringify(went)}`)
        const other = errors.filter((e) => !/status of 404/.test(e))
        assert(!other.length, other.join('; '))
        return { asks, went }
      } finally {
        docs[seg] = was
        delete modes[seg]
        standIn = null
      }
    },
  )

for (const [what, told] of [
  ['refused', () => ({ ok: false, why: { kind: 'refused' } })],
  [
    'too long for its place',
    (row) => ({ ...row, content: [{ t: 'text', s: 'Un mot de plus encore ici et pour finir. '.repeat(35) }] }),
  ],
])
  await check(
    `glance: another language chosen in which every row of the page read is ${what}: the page keeps the final version it has, and within 2 s nothing says that one is on its way, nor as its reader looks at the original and returns, or turns to the next page and back; nothing is asked (s7-long, our own stand-in faces)`,
    async () => {
      const { seg } = indexOf['s7-long']
      const d = docs[seg]
      const { targets } = d
      const part = JSON.parse(readFileSync(join(bundleOf[seg], `${partsOfHead[seg][0]}.part`), 'utf8'))
      const ids = new Set(part.flows.flat().map((m) => m.text))
      const all = JSON.parse(rowsObjects.get(`/api/v2/o/${targets.de.rows[0].path}`))
      const rows = all.rows.map((r) => (ids.has(r.id) ? { id: r.id, ...told(r) } : r))
      const bytes = Buffer.from(JSON.stringify({ ...all, rows }))
      const sha256 = createHash('sha256').update(bytes).digest('hex')
      const path = `r/${seg}/fr/fx/${sha256}`
      rowsObjects.set(`/api/v2/o/${path}`, bytes)
      docs[seg] = {
        ...d,
        targets: { ...targets, fr: { ...targets.de, rows: [{ path, sha256, bytes: bytes.length }] } },
      }
      standIn = { plan: () => 'file', log: [] }
      try {
        const { page, context, errors } = await newPage({ viewport: { width: 1280, height: 600 }, path: 'chrome.html' })
        const { seen, shows, turnTo } = glanceHands(page)
        await page.evaluate(() =>
          window.__c.open('s7-long', { site: true, narrow: 'shown', target: 'de', glance: true, typeset: true }),
        )
        await page.evaluate(glanceWatch)
        await shows(1, 'F')
        await page.evaluate(() => window.__c.reader.do({ do: 'set', prefs: { target: 'fr' } }))
        await page.waitForTimeout(2000)
        // (from here on, each word said in any frame)
        await page.evaluate(() => {
          window.__said = []
          const tick = () => {
            const said = document.querySelector('.capsule:not([data-out])')?.textContent
            if (said && window.__said.at(-1) !== said) window.__said.push(said)
            requestAnimationFrame(tick)
          }
          tick()
        })
        await page.waitForTimeout(300)
        for (const display of ['original', 'bilingual']) {
          await page.evaluate((k) => window.__c.controller.setDisplay(k), display)
          await page.waitForTimeout(600)
        }
        for (const n of [2, 1]) {
          await turnTo(n)
          await page.waitForTimeout(600)
        }
        const { said, state } = await page.evaluate(() => {
          const { rows, comes, view } = window.__c.reader.state()
          return {
            said: window.__said,
            state: { target: rows.target, rows: rows.s, original: rows.original, comes, pages: view.pages },
          }
        })
        const { went, asks } = await seen()
        await context.close()
        assert(state.target === 'fr' && state.rows === 'complete', `not French's rows: ${JSON.stringify(state)}`)
        assert(!said.length, `told of one to come: ${JSON.stringify({ said, state })}`)
        assert(
          went[1].at(-1) === 'F' && !went[1].includes('G') && !asks.length,
          `page 1: ${JSON.stringify({ went, asks })}`,
        )
        assert(!errors.length, errors.join('; '))
        return { state, went }
      } finally {
        docs[seg] = d
        rowsObjects.delete(`/api/v2/o/${path}`)
        standIn = null
      }
    },
  )

await check(
  "glance: a paper with no final version to come, our server past the visitor's limit or unable to make it: each page is read in its glance, asked once, on a desktop window beside arXiv's page and on an upright phone's with no press; nothing is greyed for it, and nothing said, its words are selected and the selection painted, with a page's top edge at the window's foot too (s7-long, our own stand-in faces, the host's translations its own)",
  async () => {
    const seg = indexOf['s7-long'].seg
    const visit = async (page0) => {
      const { page, context, errors } = await newPage({ ...page0, path: 'chrome.html' })
      const { seen, shows, turnTo } = glanceHands(page)
      await page.evaluate(() => window.__c.open('s7-long', { site: true, narrow: 'shown', glance: true }))
      await page.evaluate(glanceWatch)
      await shows(1, 'G')
      await turnTo(2)
      await shows(2, 'G')
      await page.waitForTimeout(800)
      const { asks } = await seen()
      // (its words selected as they are read, and the selection painted: no final page comes to do it)
      await page.evaluate(() => {
        const spans = [
          ...document.querySelectorAll('#right [data-page-number="2"] [data-axt-glance] > .textLayer span'),
        ]
        getSelection().selectAllChildren(spans.find((x) => x.textContent.trim().length > 30))
      })
      await frames(page)
      const { picked, paint } = await page.evaluate(glancePicked, 2)
      const now = await page.evaluate(() => {
        const w = window.__c.words('en')
        const radio = (n) => document.querySelector(`.seg.display [role="radio"][aria-label="${n}"]`)
        return {
          said: document.querySelector('.capsule:not([data-out])')?.textContent ?? null,
          chosen: [w.original, w.bilingual, w.translation].map((n) => radio(n)?.getAttribute('aria-checked')).join(),
          greyed: radio(w.translation)?.getAttribute('aria-disabled') ?? null,
        }
      })
      await context.close()
      // (page 3's head may be in view as page 2 is read)
      const again = asks.filter((n, i) => asks.indexOf(n) !== i)
      return {
        asks: asks.slice(0, 2).join(),
        again,
        painted: picked.length > 30 && !!paint?.line && paint.off < 0.1,
        paint,
        ...now,
        errors: errors.filter((e) => !/status of (404|429)/.test(e)),
      }
    }
    /** page 1 read in a window whose foot is where page 2 begins (`height`; none given: where it does, told): nothing of it shows */
    const atFoot = async (height) => {
      const { page, context } = await newPage({ viewport: { width: 1280, height: height ?? 900 }, path: 'chrome.html' })
      await page.evaluate(() => window.__c.open('s7-long', { site: true, narrow: 'shown', glance: true }))
      await page.evaluate(glanceWatch)
      await glanceHands(page).shows(1, 'G')
      await page.waitForTimeout(800)
      const now = await page.evaluate(() => ({
        next: document.querySelector('#right [data-page-number="2"]').getBoundingClientRect().top,
        said: document.querySelector('.capsule:not([data-out])')?.textContent ?? null,
      }))
      await context.close()
      return now
    }
    standIn = { plan: () => 'file', log: [] }
    const out = {}
    try {
      modes[seg] = { kind: 'cannot', html: false }
      const { next } = await atFoot()
      const foot = await atFoot(next)
      assert(foot.next === next && foot.said === null, `page 2 at the foot (${next}): ${JSON.stringify(foot)}`)
      for (const kind of ['refused', 'cannot']) {
        modes[seg] = { kind, html: false }
        out[kind] = await Promise.all([visit({ viewport: { width: 1280, height: 900 } }), visit(PHONE)])
      }
    } finally {
      delete modes[seg]
      standIn = null
    }
    const read = { asks: '1,2', again: [], painted: true, said: null, greyed: null, errors: [] }
    const want = [
      { ...read, chosen: 'false,true,false' },
      { ...read, chosen: 'false,false,true' },
    ]
    for (const got of Object.values(out))
      assert(
        want.every((x, i) => Object.entries(x).every(([k, v]) => JSON.stringify(got[i][k]) === JSON.stringify(v))),
        JSON.stringify(out),
      )
    return out
  },
)

/** how a file sets a letter page that its reader sees the same however it does: `turn`ed, its box from (x, y) on. What is on it is turned
 *  back by the page's one matrix (`start`), or, `each`, by every line's and every rule's own: its `text`, its `rect` and its `box` say
 *  where each is */
const setting = (turn = 0, [x, y] = [0, 0], each = false) => {
  const back = { 0: [1, 0, 0, 1, x, y], 90: [0, 1, -1, 0, x + 792, y], 270: [0, -1, 1, 0, x, y + 612] }[turn]
  const [w, h] = turn ? [792, 612] : [612, 792]
  const at = (u, v) => [0, 1].map((i) => u * back[i] + v * back[2 + i] + back[4 + i])
  const box = (u0, v0, u1, v1) => {
    const [a, b] = [at(u0, v0), at(u1, v1)]
    return [Math.min, Math.max].flatMap((f) => [0, 1].map((i) => f(a[i], b[i])))
  }
  return {
    page: `/MediaBox [${x} ${y} ${x + w} ${y + h}] /Rotate ${turn}`,
    start: each ? '' : `${back.join(' ')} cm`,
    text: (u, v) => (each ? `${[...back.slice(0, 4), ...at(u, v)].join(' ')} Tm` : `${u} ${v} Td`),
    rect: (u, v, w, h) => {
      const [x0, y0, x1, y1] = each ? box(u, v, u + w, v + h) : [u, v, u + w, v + h]
      return `${x0} ${y0} ${x1 - x0} ${y1 - y0} re f`
    },
    box: (...of) => box(...of).join(' '),
  }
}

/** a letter page of text on colours that end inside it: five lines in white, dark blue under their left half and dark red under
 *  the right, and five in black on two light colours; each half ends at 300 points across. `way`: how the file sets it */
const twoGrounds = (way) => {
  const words = 'plain words of a page set to be read on the colours that it stands over'
  const lines = (ink, y) =>
    `${ink} rg BT /F 11 Tf 13 TL 90 ${y} Td ${Array.from({ length: 5 }, () => `(${words}) Tj T* `).join('')}ET`
  const halves = (left, right, y) => `${left} rg 70 ${y} 230 90 re f ${right} rg 300 ${y} 230 90 re f`
  return pdf([
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    `<< /Type /Page /Parent 2 0 R ${way.page} /Contents 4 0 R /Resources << /Font << /F 5 0 R >> >> >>`,
    {
      dict: '',
      data: [
        way.start,
        halves('0 .1 .4', '.4 0 .1', 600),
        lines('1 1 1', 668),
        halves('.7 .9 1', '1 .9 .6', 400),
        lines('0 0 0', 468),
      ].join('\n'),
    },
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ])
}
for (const [set, way] of [
  ['', setting()],
  [' turned in its file, its box elsewhere on its sheet', setting(90, [30, 20])],
])
  await check(
    `glance: its picture is arXiv's page's, on a page of our own${set}: a text in white and one in black, each over two colours that end inside it. Said back in its own words, each stands in its own ink, on colours that end where the page's do, to the pixel`,
    async () => {
      const { seg } = indexOf['s7-long']
      const [at, own] = [`/api/v2/o/arxiv/${seg}.pdf`, fixtures['s7-long'].pdf]
      modes[seg] = { kind: 'not-opened', prepareMs: Number.POSITIVE_INFINITY }
      standIn = { plan: () => 'file', log: [] }
      // (what the paper's address gives meanwhile)
      const file = join(mkdtempSync(join(tmpdir(), 'axt-grounds-')), 'page.pdf')
      writeFileSync(file, twoGrounds(way))
      objects.set(at, file)
      try {
        const { page, context, errors } = await newPage({
          viewport: { width: 1500, height: 1000 },
          dpr: 2,
          path: 'chrome.html',
        })
        await page.evaluate(() => window.__c.open('s7-long', { site: true, narrow: 'shown', glance: true }))
        await waitFor(page, () => document.querySelectorAll('#right [data-axt-glance] svg text').length >= 10)
        await page.waitForTimeout(1000)
        const seen = {}
        for (const [side, slot] of [
          ['left', '#left [data-page-number="1"]'],
          ['right', '#right .axt-slot[data-page-number="1"]'],
        ]) {
          const buf = await page.locator(slot).screenshot({
            animations: 'disabled',
            ...(process.env.AXT_SHOTS ? { path: join(HERE, '.shots', `glance-grounds-${side}.png`) } : {}),
          })
          seen[side] = await page.evaluate(async (b64) => {
            const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))
            const bmp = await createImageBitmap(new Blob([bytes], { type: 'image/png' }))
            const c = new OffscreenCanvas(bmp.width, bmp.height)
            const cx = c.getContext('2d')
            cx.drawImage(bmp, 0, 0)
            const k = bmp.width / 612
            const luma = (d, i) => 0.2126 * d[i] + 0.7152 * d[i + 1] + 0.0722 * d[i + 2]
            return [600, 400].map((y) => {
              const [x0, w] = [Math.round(80 * k), Math.round(440 * k)]
              const { data } = cx.getImageData(x0, Math.round((792 - y - 85) * k), w, Math.round(80 * k))
              // (each row's place of the change from the one colour to the other, where no letter stands on it; the median)
              const [a, b] = [0, w - 1].map((x) => [...data.slice(4 * x, 4 * x + 3)])
              const near = (i, to) => to.every((v, j) => Math.abs(v - data[i + j]) < 12)
              const ends = []
              let ink = 0
              const dark = luma(a, 0) < 128
              for (let row = 0; row < data.length; row += 4 * w) {
                let x = 0
                while (x < w && !near(row + 4 * x, b)) x++
                if (x > 2 && x < w && near(row + 4 * (x - 3), a)) ends.push((x0 + x) / k)
                // (what is lighter than the darker ground's middle grey, or darker than the lighter's: the letters)
                for (let i = row; i < row + 4 * w; i += 4) if (dark ? luma(data, i) > 128 : luma(data, i) < 128) ink++
              }
              ends.sort((p, q) => p - q)
              return { rows: ends.length, end: ends[ends.length >> 1], ink: ink / k / k, a, b }
            })
          }, buf.toString('base64'))
        }
        await context.close()
        const detail = JSON.stringify(seen)
        if (process.env.AXT_SHOTS) console.log(detail)
        for (const i of [0, 1]) {
          const [l, r] = [seen.left[i], seen.right[i]]
          assert(JSON.stringify([l.a, l.b]) === JSON.stringify([r.a, r.b]), `other colours: ${detail}`)
          assert(r.rows > 20 && Math.abs(r.end - l.end) < 0.5, `its colours end elsewhere: ${detail}`)
          assert(r.ink > 0.5 * l.ink && r.ink < 2 * l.ink, `its letters in another ink: ${detail}`)
        }
        assert(!errors.filter((e) => !/status of 404/.test(e)).length, errors.join('; '))
        return seen
      } finally {
        delete modes[seg]
        standIn = null
        objects.set(at, own)
        rmSync(dirname(file), { recursive: true })
      }
    },
  )

/** a letter page of what a glance has read wrong: two rows' names drawn before their numbers, a rule between them; a row's name
 *  beside an upright line, the place past it empty; a paragraph whose last line has the next one's first beside it; a formula that
 *  ends with a sign before two words, and one whose bracket is shut in no block of the page; and a link in a green box. `way`: how the
 *  file sets it */
const tight = (way) => {
  const text = (x, y, s, face = 'F') => `BT /${face} 10 Tf ${way.text(x, y)} (${s.replace(/[()]/g, '\\$&')}) Tj ET`
  const rule = (y) => way.rect(72, y, 300, 0.5)
  const words = 'These are the words of a page as long as it is wide'
  return pdf([
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    `<< /Type /Page /Parent 2 0 R ${way.page} /Contents 4 0 R /Annots [7 0 R] /Resources << /Font << /F 5 0 R /M 6 0 R >> >> >>`,
    {
      dict: '',
      data: [
        way.start,
        ...[718, 704, 690, 660, 640, 620].map(rule),
        ...[text(80, 708, 'Profit'), text(80, 694, 'Losses'), text(200, 708, '100'), text(200, 694, '800')],
        ...[text(80, 646, 'Stat'), text(140, 646, 'Group'), text(300, 646, 'Count')],
        ...[text(80, 626, 'Std'), text(300, 626, '100'), way.rect(110, 620, 0.5, 40.5)],
        ...[572, 560, 548].map((y) => text(72, y, words)),
        ...[text(72, 536, 'and the end of it.'), text(220, 536, 'The next is here')],
        ...[text(72, 524, 'with all that it says to us.')],
        ...[
          text(72, 480, 'We take the value'),
          text(156, 480, 'x =', 'M'),
          text(174, 480, 'one half of what was given to us.'),
        ],
        ...[text(72, 440, 'We take the other case of it'), text(204, 440, 'x = (', 'M')],
      ].join('\n'),
    },
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /CMMI10 >>',
    `<< /Type /Annot /Subtype /Link /Rect [${way.box(90, 570, 140, 582)}] /Border [0 0 1] /C [0 1 0] /A << /S /URI /URI (https://arxiv.org/abs/2600.00003) >> >>`,
  ])
}
for (const [set, way] of [
  ['', setting()],
  [' turned a quarter in its file, all of it back by one matrix', setting(90, [-34, 41])],
  [' turned a quarter in its file, each line and rule of it set turned', setting(90, [-34, 41], true)],
  [' turned three quarters in its file, each line and rule of it set turned', setting(270, [-34, 41], true)],
])
  await check(
    `glance: a page of tight places, our own${set}: each row keeps its name beside its number, a longer word stays on its side of the table's line, no two translations share a character's place, a formula takes no word past its sign, is never cut in half and goes where its words go, in the page's own ink at the page's size and at four times it, and the box arXiv's page draws round a link is not drawn over the translation; the link is pressed, a drag selects the words under it as if it were not there, and the words drawn are selected, each once and in order, the selection painted on them`,
    async () => {
      const { seg } = indexOf['s7-long']
      const [at, own] = [`/api/v2/o/arxiv/${seg}.pdf`, fixtures['s7-long'].pdf]
      modes[seg] = { kind: 'not-opened', prepareMs: Number.POSITIVE_INFINITY }
      standIn = { plan: () => 'file', log: [] }
      const file = join(mkdtempSync(join(tmpdir(), 'axt-tight-')), 'page.pdf')
      writeFileSync(file, tight(way))
      objects.set(at, file)
      const line = 'These are the words of a page as long as it is wide'
      const long = `${line} ${line} ${line} and the end of it.`
      const glance = {
        'Profit Losses': 'Gain',
        Std: 'Standard deviation',
        [long]: `${long} And more of it all.`,
        'We take the value': 'We value',
      }
      const opened = async (display) => {
        const got = await newPage({ viewport: { width: 1500, height: 1000 }, dpr: 2, path: 'chrome.html' })
        await got.page.evaluate((o) => window.__c.open('s7-long', { site: true, narrow: 'shown', ...o }), {
          display,
          glance,
        })
        await waitFor(got.page, () => !!document.querySelector('#right [data-axt-glance] svg text'))
        await got.page.waitForTimeout(500)
        return got
      }
      /** the texts of the glance, each with its place on the page, in points from its foot, and in the window; or, `of`, its runs */
      const texts = (page, of = 'text') =>
        page.evaluate((of) => {
          const slot = document.querySelector('#right .axt-slot[data-page-number="1"]').getBoundingClientRect()
          const k = slot.width / 612
          return [...document.querySelectorAll(`#right [data-axt-glance] svg ${of}`)].map((t) => {
            const r = t.getBoundingClientRect()
            return {
              s: t.textContent.trim(),
              x0: (r.left - slot.left) / k,
              x1: (r.right - slot.left) / k,
              y: 792 - (r.bottom - slot.top) / k,
              at: [r.left, r.top, r.right, r.bottom],
            }
          })
        }, of)
      /** the dark points of the picture between the words before the formula and those after it, a point of the page each */
      const formula = async (page) => {
        const all = await texts(page, 'tspan')
        const [before, after] = ['value', 'one'].map((s) => all.find((t) => t.s === s))
        assert(before && after, `the formula's line: ${JSON.stringify(all)}`)
        const [x0, x1] = [before.at[2], after.at[0]]
        const clip = { x: x0, y: before.at[1], width: x1 - x0, height: before.at[3] - before.at[1] }
        const buf = await page.screenshot({ clip, animations: 'disabled' })
        const dark = await page.evaluate(async (b64) => {
          const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))
          const bmp = await createImageBitmap(new Blob([bytes], { type: 'image/png' }))
          const cx = new OffscreenCanvas(bmp.width, bmp.height).getContext('2d')
          cx.drawImage(bmp, 0, 0)
          const { data } = cx.getImageData(0, 0, bmp.width, bmp.height)
          return data.filter((v, i) => i % 4 === 0 && v < 128).length
        }, buf.toString('base64'))
        const k = (after.at[0] - before.at[2]) / (after.x0 - before.x1)
        return { x: before.x1, dark: dark / (2 * k) ** 2 }
      }
      try {
        const { page, context, errors } = await opened('bilingual')
        if (process.env.AXT_SHOTS)
          await page
            .locator('#right .axt-slot')
            .first()
            .screenshot({ path: join(HERE, '.shots', 'glance-tight.png') })
        const seen = await texts(page)
        const boxOf = (page, side) =>
          page.evaluate(
            (side) => getComputedStyle(document.querySelector(`#${side} .linkAnnotation`)).borderTopColor,
            side,
          )
        await waitFor(page, () => !!document.querySelector('#left .linkAnnotation a[href]'))
        const boxes = [await boxOf(page, 'left')]
        const formulas = [await formula(page)]
        // (four times the size: the slot's canvas coarser than the screen there, what is in view cut anew)
        await page.evaluate(() => window.__c.controller.zoomTo(4))
        await page.waitForTimeout(500)
        await page.evaluate(() => {
          const [pane, slot] = ['#right', '#right .axt-slot'].map((q) =>
            document.querySelector(q).getBoundingClientRect(),
          )
          const k = slot.width / 612
          document
            .querySelector('#right')
            .scrollBy(slot.left + 160 * k - pane.left - 300, slot.top + 312 * k - pane.top - 400)
        })
        await waitFor(page, () => !!document.querySelector('#right [data-axt-glance] canvas.axt-crops-detail'))
        await page.waitForTimeout(500)
        formulas.push(await formula(page))
        await context.close()
        // (the translation alone, where the page is drawn with links of its own: pressed at its place, and a line of words drawn over)
        const alone = await opened('translation')
        await waitFor(
          alone.page,
          () =>
            !!document.querySelector('#right .linkAnnotation a[href]') &&
            !!document.querySelector('#right [data-axt-glance] > .textLayer'),
        )
        boxes.push(await boxOf(alone.page, 'right'))
        const [link, from, to] = await alone.page.evaluate(() => {
          const a = document.querySelector('#right .linkAnnotation a')
          a.addEventListener('click', (e) => {
            e.preventDefault()
            e.stopImmediatePropagation()
            window.__pressed = (window.__pressed ?? 0) + 1
          })
          const b = a.getBoundingClientRect()
          const slot = document.querySelector('#right .axt-slot').getBoundingClientRect()
          const on = (x, y) => [slot.left + (x * slot.width) / 612, slot.top + ((792 - y) * slot.width) / 612]
          return [[(b.left + b.right) / 2, (b.top + b.bottom) / 2], on(84, 551), on(194, 551)]
        })
        await alone.page.mouse.click(...link)
        await alone.page.mouse.move(...from)
        await alone.page.mouse.down()
        await alone.page.mouse.move(...to, { steps: 6 })
        await alone.page.mouse.up()
        await frames(alone.page)
        const hand = await alone.page.evaluate(() => [window.__pressed ?? 0, String(getSelection())])
        const picked = await alone.page.evaluate(glancePicked, 1)
        const drags = await dragsOver(alone.page, '#right .linkAnnotation')
        const { copied, unsaid } = await alone.page.evaluate(glanceCopied, 1)
        await alone.context.close()
        const detail = JSON.stringify(seen)
        const on = (y) => seen.filter((t) => Math.abs(t.y - y) < 6)
        const said = (y) =>
          on(y)
            .map((t) => t.s)
            .join(' ')
        assert(said(708) === 'Profit' && said(694) === 'Losses', `a row without its name: ${detail}`)
        assert(
          on(626).every((t) => t.x1 < 110),
          `a word over the table's line: ${detail}`,
        )
        const row = [...on(536), ...(seen.some((t) => /The next/.test(t.s)) ? [] : [{ x0: 220, x1: 294 }])].sort(
          (a, b) => a.x0 - b.x0,
        )
        assert(
          row.every((t, i) => !i || t.x0 > row[i - 1].x1 - 7.5),
          `two texts in one place: ${detail}`,
        )
        assert(/one half of what/.test(said(480)), `a word cut from its sentence: ${detail}`)
        assert(!said(440), `half a formula translated: ${detail}`)
        assert(boxes.join() === 'rgb(0, 255, 0),rgba(0, 0, 0, 0)', `a link's box: ${boxes.join()}`)
        assert(hand[0] === 1 && /are the words of/.test(hand[1]), `under the hand: ${JSON.stringify(hand)}`)
        assert(
          picked.layers === 1 && picked.paint?.off < 0.1 && picked.paint.line,
          `selected: ${JSON.stringify(picked)}`,
        )
        assert(
          !unsaid.length && copied.split(' And more of it all.').length === 2,
          `its words: ${unsaid} not in ${copied}`,
        )
        // (a blank between two cells of a row, a formula between the words it stands between, and one text after another)
        assert(
          /Stat Group Count Standard deviation 100 These are .* We value x = ?one half of what was given to us\. We take the other case of it x = \($/.test(
            copied,
          ),
          `its words in order: ${copied}`,
        )
        assert(!drags.wrong.length, `a drag over its link: ${JSON.stringify(drags)}`)
        const [plain, large] = formulas
        assert(
          plain.x < 130 && plain.dark > 5 && large.dark > 0.5 * plain.dark && large.dark < 2 * plain.dark,
          `the formula's ink: ${JSON.stringify(formulas)}`,
        )
        const other = [...errors, ...alone.errors].filter((e) => !/status of 404/.test(e))
        assert(!other.length, other.join('; '))
        return { texts: seen.length, formulas }
      } finally {
        delete modes[seg]
        standIn = null
        objects.set(at, own)
        rmSync(dirname(file), { recursive: true })
      }
    },
  )

if (process.env.AXT_PUNCT_OUT)
  (await import('node:fs')).writeFileSync(process.env.AXT_PUNCT_OUT, `${JSON.stringify(punctOut, null, 1)}\n`)

await browser.close()
await server.close()
await elsewhere.close()
await hidden.close()
if (violations.length)
  console.log(`FAIL route table: ${violations.length} requests off the fixtures: ${violations.slice(0, 5).join(', ')}`)
// (a selector's part that names no check is a misspelt or a stale selector, never a pass: run alone it would pass on nothing)
const unnamed = [...named].filter(([, n]) => n === 0).map(([p]) => p)
if (unnamed.length) console.log(`FAIL selector: no check's name holds ${unnamed.map((p) => `"${p}"`).join(', ')}`)
const failed = results.filter((r) => !r.ok).length + (violations.length ? 1 : 0) + (unnamed.length ? 1 : 0)
console.log(
  `${results.length - results.filter((r) => !r.ok).length} of ${results.length} checks passed${violations.length ? ', route table violated' : ''}`,
)
process.exit(failed ? 1 : 0)
