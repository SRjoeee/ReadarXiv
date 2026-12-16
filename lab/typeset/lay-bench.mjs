// lab/typeset/lay-bench.mjs: the typesetter's speed on real papers, and whether a change of it moved a byte of what it lays.
// Every page of each pair (a paper's bundle and the pair's translate Result) laid by layPage as the reader lays it (the target's
// rules, the reader's default reading options, the target's hyphenation patterns, the served faces' Metrics measured in Node:
// served-metrics.mjs), as lab/release-check/text-order.mjs lays them. Lab data, never in the repository: the bundles and the rows
// (a release check's work directory, prepare/bundles and reader-parts/google-rows), the served faces (AXT_FACE_TABLES,
// AXT_FACE_SLICES) and the patterns (AXT_HYPH); without them it says so and exits 2.
//
//   node --expose-gc --import tsx lab/typeset/lay-bench.mjs --bundles=<dir> --rows=<dir> [options] [<pair>…]
//
// Arms: `head`, this tree's packages/typeset; with --base=<git ref>, `base`, that ref's packages/typeset/src (extracted to a
// temporary directory, removed at the end; the other workspace packages are this tree's). Each arm's Pages are compared page by
// page, before the timing and after it: a page whose bytes differ (lay-bench-lib.mjs pageBytes) is named with its first
// difference, and the run exits 1. This is the comparison of two versions; I6 (purity.test.ts, reader-parts) holds one version
// to itself, not a change to the one before it.
// Timing: `--warm` rounds (default 4) then `--rounds` rounds an arm (default 8, never fewer), two arms interleaved ABBA (warm-up
// BAAB); a round lays every page once, a GC run before it where --expose-gc gives one. Each arm's median total over its rounds,
// the totals' range, and the medians of the rounds' page p50, p95, p99 (nearest rank); two arms differ only past their two
// spreads added (the speed check's rule, lab/release-check/perf.mjs); and paired, each ABBA half's head total against its base's,
// the median and range of those changes (a drift of a busy machine moves both rounds of a pair alike).
// Options:
//   --counts             the calls of one lay of every page by the head arm: Metrics.advance, .ink, .holds, .ready, and the
//                        breaker's breakLines (counted in a temporary copy of the head's sources, one line added to break.ts)
//   --profile=<file>     a V8 CPU profile of the head arm's timed rounds alone (node:inspector, the warm-up and the loading
//                        outside it), written to <file>, and its 20 functions of the most self time printed
//   --save=<file>        each page's digest written (JSON: pair -> page -> sha256 of its bytes)
//   --against=<file>     the head arm's digests compared with a saved file's, page by page (another tree's, another day's)
//   --time=0             no timing: the comparisons and the counts alone
//   --meter=served       the lab measurer alone, without the reader's cache in front of it
// Default pairs: the six of the 2026-12 audit (DEFAULT_PAIRS): zh, ja and de; tables, figures, long and short.
// Not shipped; the timing wants a quiet machine (no other heavy job beside it).
import { execFileSync } from 'node:child_process'
import { cpSync, existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { armOrder, armSummary, compareArms, digestOf, firstDiff, pageBytes, pairedChange, roundOf, shortOf, topOfProfile } from './lay-bench-lib.mjs'

const ROOT = join(import.meta.dirname, '..', '..')
const DEFAULT_PAIRS = ['2608.08481v1-zh', '2610.21491v1-zh', '2610.37818v1-zh', '2610.20808v1-zh', '2602.23285v2-ja', '2608.16117v1-de']
const arg = (n) => process.argv.find((a) => a.startsWith(`--${n}=`))?.slice(n.length + 3) ?? null
const flag = (n) => process.argv.includes(`--${n}`)
const BUNDLES = arg('bundles'),
  ROWS = arg('rows'),
  BASE = arg('base'),
  SAVE = arg('save'),
  AGAINST = arg('against'),
  PROFILE = arg('profile')
const ROUNDS = Math.max(8, Number(arg('rounds') ?? 8)),
  WARM = Number(arg('warm') ?? 4),
  TIME = arg('time') !== '0'
if (!BUNDLES || !ROWS) {
  console.error('lab/typeset/lay-bench.mjs --bundles=<dir> --rows=<dir> [--base=<ref>] [--counts] [--profile=<file>] [--save=<file>] [--against=<file>] [--rounds=8] [--warm=4] [--time=0] [<pair>…]')
  process.exit(2)
}
const { hasServed, servedMetrics } = await import('./served-metrics.mjs')
const HYPH = process.env.AXT_HYPH ?? null
if (!hasServed || !HYPH || !existsSync(HYPH)) {
  console.log('lay-bench: no served faces or patterns (AXT_FACE_TABLES, AXT_FACE_SLICES, AXT_HYPH): nothing laid')
  process.exit(2)
}

// The arms' typesetters, each bundled by esbuild as a build bundles it (no keepNames: tsx's transform names every closure at
// its creation, a call the product never makes), into a temporary directory removed at the end however the run ends. An arm
// not this tree's own is a temporary tree (the base's sources at a ref, the counting copy) whose node_modules are this tree's
const temps = []
const cleanup = () => {
  for (const d of temps.splice(0)) rmSync(d, { recursive: true, force: true })
}
process.on('exit', cleanup)
for (const s of ['SIGINT', 'SIGTERM']) process.on(s, () => process.exit(130))
const tempTree = (label) => {
  // (its real path: the profile names a module by it, /private/var on macOS)
  const d = realpathSync(mkdtempSync(join(tmpdir(), `lay-bench-${label}-`)))
  temps.push(d)
  return d
}
const linkModules = (d) => symlinkSync(join(ROOT, 'packages/typeset/node_modules'), join(d, 'packages/typeset/node_modules'))
const { buildSync } = await import('esbuild')
const bundles = new Map()
/** an arm's typesetter: its tree's packages/typeset bundled, imported; its bundle's file and its sections (the file each line
 *  of the bundle came from, by esbuild's `// <path>` comments) for the profile's report */
const armOf = async (tree, label) => {
  const out = join(tempTree(`${label}-bundle`), `${label}.mjs`)
  buildSync({ absWorkingDir: tree, entryPoints: ['packages/typeset/src/index.ts'], bundle: true, format: 'esm', platform: 'node', target: 'esnext', keepNames: false, outfile: out, logLevel: 'error' })
  const lines = readFileSync(out, 'utf8').split('\n')
  const sections = []
  lines.forEach((l, i) => {
    const m = /^\/\/ ((?:packages|node_modules)\/\S+)$/.exec(l)
    if (m) sections.push([i, m[1]])
  })
  bundles.set(pathToFileURL(out).href, { lines, sections })
  return import(pathToFileURL(out).href)
}
const arms = { head: await armOf(ROOT, 'head') }
if (BASE) {
  const d = tempTree('base')
  const tar = execFileSync('git', ['-C', ROOT, 'archive', BASE, 'packages/typeset/src', 'packages/typeset/package.json'], { maxBuffer: 1 << 28 })
  execFileSync('tar', ['-x', '-C', d], { input: tar })
  linkModules(d)
  arms.base = await armOf(d, 'base')
}
// (the counting copy: one line at the head of breakLines' body; a tree where that line cannot be placed says so)
let counted = null
const COUNT = { breaks: 0 }
if (flag('counts')) {
  const d = tempTree('counts')
  cpSync(join(ROOT, 'packages/typeset/src'), join(d, 'packages/typeset/src'), { recursive: true })
  cpSync(join(ROOT, 'packages/typeset/package.json'), join(d, 'packages/typeset/package.json'))
  linkModules(d)
  const f = join(d, 'packages/typeset/src/breaker/break.ts')
  const src = readFileSync(f, 'utf8')
  const at = src.indexOf('function breakLines(')
  const body = at < 0 ? -1 : src.indexOf('): Broken {\n', at)
  if (body < 0) console.log('lay-bench: breakLines not found in break.ts: its calls are not counted')
  else {
    const cut = body + '): Broken {\n'.length
    writeFileSync(f, `${src.slice(0, cut)}  ;(globalThis.__layBench ??= { breaks: 0 }).breaks++\n${src.slice(cut)}`)
  }
  counted = await armOf(d, 'counts')
  globalThis.__layBench = COUNT
}
/** where a profile's function stands: its bundle's source file and the line's text, or its own file */
const locate = (url, line) => {
  const b = bundles.get(url)
  if (!b) return null
  let file = '?'
  for (const [i, f] of b.sections) if (i <= line) file = f
  return `${file} (${b.lines[line]?.trim().slice(0, 60) ?? ''})`
}

const { ruleTag } = await import('../../packages/reader/src/compose/typeset.ts')
const { leftKinds } = await import('../../packages/reader/src/compose/classes.ts')
const { bundleOf } = await import('../../packages/reader/e2e/text-order.mjs')
// (the Metrics: the served faces measured in Node, with the reader's own cache in front of them by default (`--meter=front`:
// one key and one lookup a call, packages/reader/src/compose/served.ts measured), so that a call costs what it costs the
// reader once measured; the lab measurer alone looks a text up twice a call. Its numbers are the measurer's, unchanged)
const served = servedMetrics()
const frontOf = (m) => {
  const cache = new Map()
  const of = (face, text) => {
    const key = `${face}\u0000${text}`
    let v = cache.get(key)
    if (!v) cache.set(key, (v = [m.advance(face, 100, text), m.ink(face, 100, text)]))
    return v
  }
  return {
    ready: m.ready,
    advance: (face, size, text) => {
      const w = of(face, text)[0]
      return size === 100 ? w : (w * size) / 100
    },
    ink: (face, size, text) => {
      const k = of(face, text)[1]
      return size === 100 ? k : [(k[0] * size) / 100, (k[1] * size) / 100, (k[2] * size) / 100]
    },
  }
}
const metrics = (arg('meter') ?? 'front') === 'front' ? frontOf(served) : served

// The inputs: every page part of each pair, its rows, its rules
const read = (p) => JSON.parse(readFileSync(p, 'utf8'))
const named = process.argv.slice(2).filter((a) => !a.startsWith('--'))
const pairs = named.length ? named : DEFAULT_PAIRS
const LANG = { zh: 'zh-Hans', 'zh-TW': 'zh-Hant' }
const patternFiles = new Map()
const patternsOf = (lang) => {
  if (!patternFiles.has(lang)) {
    const f = join(HYPH, `${lang}.json`)
    patternFiles.set(lang, existsSync(f) ? read(f) : null)
  }
  return patternFiles.get(lang)
}
/** a pair's rules as an arm makes them: its own rulesFor and hyphenationOf, the reader's default reading options */
const rulesOf = (arm, tag) => {
  const hyph = {}
  for (const l of arm.rulesFor(tag).patterns) {
    const v = patternsOf(l)
    hyph[l] = v ? arm.hyphenationOf({ patterns: v.patterns ?? [], exceptions: v.exceptions ?? [] }) : null
  }
  return arm.rulesFor(tag, { leave: leftKinds(null) }, hyph)
}
const inputs = []
for (const pair of pairs) {
  const paper = pair.replace(/-[a-z]{2,3}(-[A-Z]{2})?$/, '')
  const code = pair.slice(paper.length + 1)
  const tag = ruleTag(LANG[code] ?? code)
  const bdir = join(BUNDLES, paper),
    rfile = join(ROWS, `${pair}.json`)
  if (!tag || !existsSync(join(bdir, 'head.json')) || !existsSync(rfile)) {
    console.log(`lay-bench: ${pair} not read (${!tag ? 'no rule set' : !existsSync(rfile) ? 'no rows' : 'no bundle'})`)
    continue
  }
  const b = bundleOf(bdir)
  const byId = new Map(read(rfile).results.map((r) => [r.id, r]))
  const rows = { get: (id) => byId.get(id), done: true, kept: (id) => b.kept.has(id) }
  for (const [n, part] of b.parts) inputs.push({ pair, n, tag, part, rows })
}
if (!inputs.length) {
  console.log('lay-bench: no page read')
  process.exit(2)
}
console.log(`lay-bench: ${inputs.length} pages of ${new Set(inputs.map((x) => x.pair)).size} pairs; arms ${Object.keys(arms).join(', ')}`)

// Each arm's calls, made once: a page's part, rows, rules and the Metrics
const callsOf = (arm, m = metrics) => {
  const rules = new Map()
  return inputs.map((x) => {
    if (!rules.has(x.pair)) rules.set(x.pair, rulesOf(arm, x.tag))
    return [x.part, x.rows, rules.get(x.pair), m]
  })
}
const calls = Object.fromEntries(Object.entries(arms).map(([k, arm]) => [k, callsOf(arm)]))
/** an arm laying every page once: its laid Pages, in the inputs' order */
const layAll = (arm, args) => args.map((a) => arm.layPage(...a))

// The comparisons: each page's bytes by every arm (and the counting copy), and the head's against a saved run
let failed = false
const digestsOf = (arm, args) => {
  const out = new Map()
  const pages = layAll(arm, args)
  for (const [i, x] of inputs.entries()) {
    const bytes = pageBytes(pages[i])
    out.set(`${x.pair}\t${x.n}`, { bytes, digest: digestOf(bytes) })
  }
  return out
}
const compare = (label, a, b) => {
  let differ = 0
  for (const [k, va] of a) {
    const vb = b.get(k)
    if (!vb || vb.digest === va.digest) continue
    differ++
    const [pair, n] = k.split('\t')
    const d = vb.bytes && va.bytes ? firstDiff(JSON.parse(va.bytes), JSON.parse(vb.bytes)) : null
    console.log(`  ${label}: ${pair} p${n} differs${d ? ` at ${d.path}: ${shortOf(d.a)} -> ${shortOf(d.b)}` : ''}`)
  }
  const missing = [...b.keys()].filter((k) => !a.has(k)).length + [...a.keys()].filter((k) => !b.has(k)).length
  console.log(`${label}: ${differ} of ${a.size} pages differ${missing ? `, ${missing} pages in one side alone` : ''}`)
  if (differ || missing) failed = true
}
const before = Object.fromEntries(Object.entries(arms).map(([k, arm]) => [k, digestsOf(arm, calls[k])]))
if (arms.base) compare('base -> head', before.base, before.head)
if (AGAINST) {
  const saved = read(AGAINST)
  // (the saved pages this run lays: a run of fewer pairs is compared on its own)
  const other = new Map(Object.entries(saved.pages).flatMap(([k, digest]) => (before.head.has(k) ? [[k, { digest }]] : [])))
  compare(`${AGAINST} -> head`, other, before.head)
}
if (SAVE) {
  writeFileSync(SAVE, `${JSON.stringify({ made: new Date().toISOString(), pages: Object.fromEntries([...before.head].map(([k, v]) => [k, v.digest])) }, null, 1)}\n`)
  console.log(`digests written: ${SAVE}`)
}

// The counts: one lay of every page by the counting copy, its Metrics counted
if (counted) {
  const n = { advance: 0, ink: 0, holds: 0, ready: 0 }
  const counting = { ...metrics }
  for (const k of Object.keys(n))
    if (metrics[k])
      counting[k] = (...a) => {
        n[k]++
        return metrics[k](...a)
      }
  const args = callsOf(counted, counting)
  COUNT.breaks = 0
  compare('head -> the counting copy', before.head, digestsOf(counted, args))
  console.log(`calls, one lay of every page: advance ${n.advance}, ink ${n.ink}, holds ${n.holds}, ready ${n.ready}, breakLines ${COUNT.breaks}`)
}

// The timing
const roundOfArm = (k) => {
  globalThis.gc?.()
  const lay = arms[k].layPage
  const times = []
  for (const a of calls[k]) {
    const t0 = performance.now()
    lay(...a)
    times.push(performance.now() - t0)
  }
  return times
}
const f = (x, d = 1) => x.toFixed(d)
if (TIME || PROFILE) {
  const names = PROFILE || !arms.base ? ['head'] : ['base', 'head']
  const order = armOrder(names, ROUNDS, WARM)
  for (const a of order.warm) roundOfArm(a)
  let session = null
  if (PROFILE) {
    const { Session } = await import('node:inspector/promises')
    session = new Session()
    session.connect()
    await session.post('Profiler.enable')
    await session.post('Profiler.setSamplingInterval', { interval: 100 })
    await session.post('Profiler.start')
  }
  const rounds = Object.fromEntries(names.map((k) => [k, []]))
  const pagesAll = Object.fromEntries(names.map((k) => [k, []]))
  const totals = []
  for (const a of order.timed) {
    const times = roundOfArm(a)
    const r = roundOf(times)
    rounds[a].push(r)
    pagesAll[a].push(times)
    totals.push(r.total)
  }
  if (session) {
    const { profile } = await session.post('Profiler.stop')
    session.disconnect()
    writeFileSync(PROFILE, JSON.stringify(profile))
    const top = topOfProfile(profile, 20, ROOT, locate)
    console.log(`CPU profile of the head's ${ROUNDS} rounds: ${PROFILE}, ${f(top.all, 0)} ms sampled; the 20 functions of the most self time:`)
    console.log('   self ms   share  total ms  function')
    for (const r of top.rows) console.log(`  ${f(r.self).padStart(8)}  ${f(100 * r.share).padStart(5)}%  ${f(r.total).padStart(8)}  ${r.key}`)
  }
  console.log(`timing: ${WARM} warm-up rounds, ${ROUNDS} rounds an arm (${order.timed.map((a) => (a === 'base' ? 'A' : 'B')).join('')}${names.length === 2 ? ': A base, B head' : ''}), ${inputs.length} pages a round${globalThis.gc ? ', a GC before each round' : ' (no --expose-gc: no GC between rounds)'}`)
  const summaries = {}
  for (const a of names) {
    const s = (summaries[a] = armSummary(rounds[a]))
    console.log(`  ${a}: total ${f(s.total)} ms (range ${f(s.min)}-${f(s.max)}), a page p50 ${f(s.p50, 2)}, p95 ${f(s.p95, 2)}, p99 ${f(s.p99, 2)} ms`)
  }
  if (summaries.base) {
    const c = compareArms(summaries.base, summaries.head)
    console.log(`  head against base: ${c.delta >= 0 ? '+' : ''}${f(c.delta)} ms, ${c.change >= 0 ? '+' : ''}${f(100 * c.change)} %, ${c.beyondNoise ? 'beyond' : 'within'} the two spreads (${f(summaries.base.spread)} + ${f(summaries.head.spread)} ms)`)
    const p = pairedChange(order.timed, totals, 'base', 'head')
    const pc = (x) => `${x >= 0 ? '+' : ''}${f(100 * x)} %`
    console.log(`  paired, each ABBA half's head against its base: median ${pc(p.median)} (range ${pc(p.min)} to ${pc(p.max)}, ${p.pairs} pairs)`)
  }
  // (the slowest pages of the head, by their median over its rounds: where a page's time goes is read by --profile)
  const per = inputs.map((x, i) => ({ x, ms: pagesAll.head.map((r) => r[i]).sort((p, q) => p - q)[Math.floor(pagesAll.head.length / 2)] }))
  per.sort((p, q) => q.ms - p.ms)
  console.log(`  the head's slowest pages: ${per.slice(0, 5).map((p) => `${p.x.pair} p${p.x.n} ${f(p.ms)} ms`).join(', ')}`)
}

// The comparisons again, after the timing: a lay that changed its own output across rounds is a failure of its own
const after = Object.fromEntries(Object.entries(arms).map(([k, arm]) => [k, digestsOf(arm, calls[k])]))
for (const k of Object.keys(arms)) compare(`${k} before -> after the timing`, before[k], after[k])
process.exit(failed ? 1 : 0)
