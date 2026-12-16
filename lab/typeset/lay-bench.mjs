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
// Timing: `--warm` rounds an arm (default 2) then `--rounds` rounds an arm (default 8, never fewer), two arms interleaved ABBA
// (warm-up BAAB); a round lays every page once, a GC run before it where --expose-gc gives one. Each arm's median total over its rounds,
// the totals' range, and the medians of the rounds' page p50, p95, p99 (nearest rank); two arms differ only past their two
// spreads added (the speed check's rule, lab/release-check/perf.mjs); and paired, each ABBA half's head total against its base's,
// the median and range of those changes (a drift of a busy machine moves both rounds of a pair alike).
// Options:
//   --counts             the calls of one lay of every page by the head arm: Metrics.advance, .ink, .holds, .ready, the
//                        breaker's breakLines, and layoutAt by the fill context it runs in, with the lays a fill could reuse
//                        (fillCounts) (counted in a temporary copy of the head's sources: one line added to break.ts, and
//                        layoutAt, fillLeadsOf and fillPage each called through a function that counts)
//   --profile=<file>     a V8 CPU profile of the head arm's timed rounds alone (node:inspector, the warm-up and the loading
//                        outside it), written to <file>, its 20 functions of the most self time printed, and the share of
//                        layPage's time each of --functions=<a,b> (default fillLeadsOf,fillPage) has on its stack;
//                        --profile-arm=base profiles the base arm instead
//   --save=<file>        each page's digest written (JSON: pair -> page -> sha256 of its bytes)
//   --against=<file>     the head arm's digests compared with a saved file's, page by page (another tree's, another day's)
//   --time=0             no timing: the comparisons and the counts alone
//   --meter=served       the lab measurer alone, without the reader's cache in front of it
// Default pairs: the six of the 2026-12 audit (DEFAULT_PAIRS): zh, ja and de; tables, figures, long and short.
// Not shipped; the timing wants a quiet machine (no other heavy job beside it).
import { execFileSync } from 'node:child_process'
import { cpSync, existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { median } from '../release-check/perf.mjs'
import { armOrder, armSummary, compareArms, digestOf, firstDiff, mergeProfiles, pageBytes, pairedChange, roundOf, sharesOfProfile, shortOf, topOfProfile } from './lay-bench-lib.mjs'

const ROOT = join(import.meta.dirname, '..', '..')
/**
 * The fill's lays, counted by the counting copy: each layoutAt call by the innermost fill context it runs in (fillLeadsOf,
 * fillPage, else none), its time, and against the same unit's (tokens') previous lay in that context's call: whether the state
 * moved only its leading (`lead`, `leads`), whether every line stands on a slot as wide as the previous lay's line of its
 * index (x0, x1, block, page, centring: walk.ts sameAcross's measure), and whether the lines hold the same items (the
 * breaks), the previous lay opening no line (TeX's \lineskip rule: walk.ts floorOf takes no lay that opened one for a floor).
 * Candidates for fit/walk.ts's floor (floorOf, asFloor, moved), not lays it serves: its other checks (the rule at the new
 * slots' places, the slot after the last line, the slots' order) are not applied, and the time counted is the whole lay's,
 * the placement and the slots with the breaking (2026-12-16: the lays these counted cost 121 ms of B.break where they
 * counted 780 ms whole)
 */
function fillCounts() {
  const by = new Map()
  const ctxOf = (name) => {
    if (!by.has(name))
      by.set(name, { calls: 0, ms: 0, again: 0, onlyLead: 0, sameSlots: 0, reusable: 0, reusableMs: 0, first: 0, firstMs: 0, firstState: 0, firstSame: 0, firstSameMs: 0, laidOutMs: 0, droppedLaidOutMs: 0, dropped: 0 })
    return by.get(name)
  }
  const stripLead = ({ lead: _l, leads: _ls, ...rest }) => JSON.stringify(rest)
  const stripBox = ({ box: _b, ...rest }) => JSON.stringify(rest)
  const slotsOf = (l) => l.lines.map((x) => [x.x0, x.x1, x.block, x.page, x.centred].join(',')).join(';')
  const breaksOf = (l) =>
    `${l.clipped ? 'clipped ' : ''}${l.lines.map((x) => x.items.map((it) => `${it.t.s ?? (it.t.crop ? '#crop' : it.t.space ? ' ' : '#')}${it.cut ? '~' : ''}`).join('\u0001')).join('\n')}`
  // (a lay as placed: its lines' baselines, slots and items, and each item's place)
  const placedOf = (l) =>
    `${breaksOf(l)}\n${slotsOf(l)}\n${l.lines.map((x) => [x.baseline, ...x.items.map((it) => it.x)].join(',')).join(';')}`
  /** the layouts a fill context's call kept: its unit's (or units') layout and fill layout, as it ends */
  const keptOf = (name, a) => {
    const units = name === 'fillPage' ? [...a[0], ...(a[3]?.continuing ?? [])] : [a[0]]
    return new Set(units.flatMap((u) => [u.layout, u.fillLaid?.l]).filter(Boolean))
  }
  return {
    by,
    laidOutMs: 0,
    members: new Map(),
    passes: 0,
    searches: [],
    /** a try of the fill leadings' search (brokenAt's, outside a layoutAt that counts its own): its leading, in its frame */
    broken(st) {
      if (!this.current) this.stack.at(-1)?.tries.push(st.lead)
    },
    within(name, run, a) {
      const frame = { name, last: new Map(), unit: name === 'fillLeadsOf' ? a[0] : null, calls: [], tries: [] }
      this.stack.push(frame)
      const t0 = performance.now()
      try {
        return run()
      } finally {
        this.stack.pop()
        // (a fill leadings' search: its unit's kind (a run of one named so), the leadings it tried in order, its fitted
        // leading and the one it kept)
        if (name === 'fillLeadsOf') {
          const u = a[0]
          const kind = (u.unit?.kind ?? u.parent?.unit?.kind ?? '?') + (u.parent ? ' (run)' : '')
          this.searches.push({ kind, tries: frame.tries, lo: u.layout.state.lead, kept: u.fillLead, ms: performance.now() - t0 })
        }
        // (the lays this call made that it did not keep: their laidOut was work for a result thrown away)
        const kept = keptOf(name, a)
        const c = ctxOf(name)
        for (const x of frame.calls)
          if (!kept.has(x.l)) {
            c.dropped++
            c.droppedLaidOutMs += x.laidOutMs
          }
      }
    },
    layoutAt(run, [tokens, , , , st]) {
      const rec = { l: null, laidOutMs: 0 }
      const outer = this.current
      this.current = rec
      const t0 = performance.now()
      const l = run()
      const ms = performance.now() - t0
      this.current = outer
      rec.l = l
      const frame = this.stack.at(-1)
      const c = ctxOf(frame?.name ?? 'none')
      c.calls++
      c.ms += ms
      c.laidOutMs += rec.laidOutMs
      if (!frame) return l
      frame.calls.push(rec)
      frame.tries.push(st.lead)
      const prev = frame.last.get(tokens)
      frame.last.set(tokens, { st, l })
      if (!prev) {
        // (the first lay of the unit in its fill: is it the walk's own, the unit's layout as the fit left it?)
        if (frame.unit?.tokens === tokens) {
          c.first++
          c.firstMs += ms
          if (stripBox(frame.unit.layout.state) === stripBox(st)) c.firstState++
          if (placedOf(frame.unit.layout) === placedOf(l)) {
            c.firstSame++
            c.firstSameMs += ms
          }
        }
        return l
      }
      c.again++
      if (stripLead(prev.st) !== stripLead(st)) return l
      c.onlyLead++
      if (slotsOf(prev.l) !== slotsOf(l) || prev.l.lines.length !== l.lines.length) return l
      c.sameSlots++
      if (breaksOf(prev.l) !== breaksOf(l) || prev.l.lines.some((x) => x.opened > 0)) return l
      c.reusable++
      c.reusableMs += ms
      return l
    },
    laidOut(run) {
      const t0 = performance.now()
      const out = run()
      const ms = performance.now() - t0
      this.laidOutMs += ms
      if (this.current) this.current.laidOutMs += ms
      return out
    },
    boxes: new Map(),
    /** a box's call: the calls whose result `hit` counts (a run, a line, a floor), and the pages and papers they fell on */
    box(kind, r, hit) {
      const k = this.boxes.get(kind) ?? { calls: 0, hits: 0, pages: new Set(), pairs: new Set() }
      this.boxes.set(kind, k)
      const n = Number(hit(r))
      k.calls++
      if (n) {
        k.hits += n
        k.pages.add(`${this.pair}\t${this.page}`)
        k.pairs.add(this.pair)
      }
      return r
    },
    member(p) {
      const k = `${this.pair}\t${p.ord}`
      this.members.set(k, (this.members.get(k) ?? 0) + 1)
    },
  }
}
const DEFAULT_PAIRS = ['2608.08481v1-zh', '2610.21491v1-zh', '2610.37818v1-zh', '2610.20808v1-zh', '2602.23285v2-ja', '2608.16117v1-de']
const arg = (n) => process.argv.find((a) => a.startsWith(`--${n}=`))?.slice(n.length + 3) ?? null
const flag = (n) => process.argv.includes(`--${n}`)
const BUNDLES = arg('bundles'),
  ROWS = arg('rows'),
  BASE = arg('base'),
  SAVE = arg('save'),
  AGAINST = arg('against'),
  PROFILE = arg('profile')
/** a count option's value: a whole number from `least` up, else the usage error (`--rounds=eight` timed no round and still said
 *  the arms were within their spreads) */
const countOf = (n, def, least) => {
  const v = Number(arg(n) ?? def)
  if (Number.isInteger(v) && v >= least) return v
  console.error(`lay-bench: --${n}=${arg(n)}: a whole number from ${least} up`)
  process.exit(2)
}
const ROUNDS = Math.max(8, countOf('rounds', 8, 1)),
  WARM = countOf('warm', 2, 0),
  TIME = arg('time') !== '0'
if (!BUNDLES || !ROWS) {
  console.error('lab/typeset/lay-bench.mjs --bundles=<dir> --rows=<dir> [--base=<ref>] [--counts] [--profile=<file>] [--save=<file>] [--against=<file>] [--rounds=8] [--warm=2] [--time=0] [<pair>…]')
  process.exit(2)
}
// (one file for both would write the reference over itself after a run that failed against it, so that the same run again
// passes: the failure could not be reproduced)
if (SAVE && AGAINST && resolve(SAVE) === resolve(AGAINST)) {
  console.error(`lay-bench: --save and --against name one file (${AGAINST}): the reference would be written over`)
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
    // (a path esbuild writes relative to the tree: a dependency outside a base's tree, `../…/packages/text/…`, named from its
    // `packages/` or `node_modules/` on)
    const m = /^\/\/ (?:\S*\/)?((?:packages|node_modules)\/\S+)$/.exec(l)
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
// (the counting copy: one line at the head of breakLines' body; layoutAt, fillLeadsOf and fillPage each renamed and called
// through a function of the same name that tells the bench (fill contexts, the lays they ask). A tree where one cannot be
// placed says so, and that count is not made)
let counted = null
const COUNT = { breaks: 0, stack: [], ...fillCounts() }
/** a source's declaration of `name` renamed `<name>__lb`, a function of that name appended that calls it through `wrap` */
const wrapFunction = (file, name, wrap) => {
  const src = readFileSync(file, 'utf8')
  const m = new RegExp(`^(export )?function ${name}\\(`, 'm').exec(src)
  if (!m) return console.log(`lay-bench: ${name} not found in ${file.split('/src/')[1]}: its count is not made`)
  const renamed = `${src.slice(0, m.index)}${m[1] ?? ''}function ${name}__lb(${src.slice(m.index + m[0].length)}`
  writeFileSync(file, `${renamed}\n${m[1] ?? ''}function ${name}(...a) { return ${wrap(`${name}__lb`)} }\n`)
}
if (flag('counts')) {
  const d = tempTree('counts')
  cpSync(join(ROOT, 'packages/typeset/src'), join(d, 'packages/typeset/src'), { recursive: true })
  cpSync(join(ROOT, 'packages/typeset/package.json'), join(d, 'packages/typeset/package.json'))
  linkModules(d)
  const src = (f) => join(d, 'packages/typeset/src', f)
  const f = src('breaker/break.ts')
  const text = readFileSync(f, 'utf8')
  const at = text.indexOf('function breakLines(')
  const body = at < 0 ? -1 : text.indexOf('): Broken {\n', at)
  if (body < 0) console.log('lay-bench: breakLines not found in break.ts: its calls are not counted')
  else {
    const cut = body + '): Broken {\n'.length
    writeFileSync(f, `${text.slice(0, cut)}  ;globalThis.__layBench.breaks++\n${text.slice(cut)}`)
  }
  wrapFunction(src('fit/at.ts'), 'layoutAt', (g) => `globalThis.__layBench.layoutAt(() => ${g}(...a), a)`)
  wrapFunction(src('fit/at.ts'), 'brokenAt', (g) => `(globalThis.__layBench.broken(a[4]), ${g}(...a))`)
  wrapFunction(src('shared/fill-leads.ts'), 'fillLeadsOf', (g) => `globalThis.__layBench.within('fillLeadsOf', () => ${g}(...a), a)`)
  wrapFunction(src('shared/fill-page.ts'), 'fillPage', (g) => `globalThis.__layBench.within('fillPage', () => ${g}(...a), a)`)
  wrapFunction(src('breaker/place.ts'), 'laidOut', (g) => `globalThis.__layBench.laidOut(() => ${g}(...a))`)
  wrapFunction(src('lay/member.ts'), 'layMember', (g) => `(globalThis.__layBench.member(a[0]), ${g}(...a))`)
  wrapFunction(src('shared/fill-pass.ts'), 'fillPass', (g) => `(globalThis.__layBench.passes++, ${g}(...a))`)
  // (the three boxes: a group's box on a laid line, SpanAt.box (boxRuns); a table cell's box, FitBlock.box (boxLines); the page
  // fill's box state moving a unit's floor, FitState.box (footFloorAt, paraFloorAt: a floor stated))
  wrapFunction(src('breaker/break.ts'), 'boxRuns', (g) => `globalThis.__layBench.box('groups', ${g}(...a), (r) => r.length)`)
  wrapFunction(src('breaker/place.ts'), 'boxLines', (g) => `(globalThis.__layBench.box('cells', null, () => a[0].filter((l) => a[1][l.block]?.box && l.items.length).length), ${g}(...a))`)
  wrapFunction(src('breaker/slots.ts'), 'footFloorAt', (g) => `globalThis.__layBench.box('floors', ${g}(...a), (r) => r !== null)`)
  wrapFunction(src('breaker/slots.ts'), 'paraFloorAt', (g) => `globalThis.__layBench.box('floors', ${g}(...a), (r) => r !== null)`)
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
/** a language's patterns file; one a pair's rules name and AXT_HYPH lacks stops the run (exit 2): laid without them, every
 *  arm would hyphenate nothing alike and compare equal on a lay the reader never makes */
const patternsOf = (lang) => {
  if (!patternFiles.has(lang)) {
    const f = join(HYPH, `${lang}.json`)
    if (!existsSync(f)) {
      console.log(`lay-bench: no patterns for ${lang} (${f}): nothing laid`)
      process.exit(2)
    }
    patternFiles.set(lang, read(f))
  }
  return patternFiles.get(lang)
}
/** a pair's rules as an arm makes them: its own rulesFor and hyphenationOf, the reader's default reading options */
const rulesOf = (arm, tag) => {
  const hyph = {}
  for (const l of arm.rulesFor(tag).patterns) {
    const v = patternsOf(l)
    hyph[l] = arm.hyphenationOf({ patterns: v.patterns ?? [], exceptions: v.exceptions ?? [] })
  }
  return arm.rulesFor(tag, { leave: leftKinds(null) }, hyph)
}
const inputs = []
/** the pairs asked and not read: the run fails at its end (its pages and times are not those of the pairs asked) */
const unread = []
for (const pair of pairs) {
  const paper = pair.replace(/-[a-z]{2,3}(-[A-Z]{2})?$/, '')
  const code = pair.slice(paper.length + 1)
  const tag = ruleTag(LANG[code] ?? code)
  const bdir = join(BUNDLES, paper),
    rfile = join(ROWS, `${pair}.json`)
  if (!tag || !existsSync(join(bdir, 'head.json')) || !existsSync(rfile)) {
    console.log(`lay-bench: ${pair} not read (${!tag ? 'no rule set' : !existsSync(rfile) ? 'no rows' : 'no bundle'})`)
    unread.push(pair)
    continue
  }
  const b = bundleOf(bdir)
  const byId = new Map(read(rfile).results.map((r) => [r.id, r]))
  // (the rows must answer every unit the parts ask a translator for, a refusal a row too, as the reader's harness requires: a
  // member without its row is left untranslated, the work timed is not the page's, and both arms agree on it)
  const asked = new Set()
  for (const part of b.parts.values())
    for (const flow of part.flows) for (const m of flow) if (typeof m.text === 'string' && !m.why && !b.kept.has(m.text)) asked.add(m.text)
  const missing = [...asked].filter((id) => !byId.has(id)).length
  if (missing) {
    console.log(`lay-bench: ${pair} not read (${missing} of the ${asked.size} units its parts ask have no row)`)
    unread.push(pair)
    continue
  }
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
let failed = unread.length > 0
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
  // (the saved pages of the pairs this run asks: a run of fewer pairs is compared on its own, a page of one of its pairs the
  // run lacks or adds still counted, a pair asked and not read among them)
  const run = new Set(pairs)
  const other = new Map(Object.entries(saved.pages).flatMap(([k, digest]) => (run.has(k.split('\t')[0]) ? [[k, { digest }]] : [])))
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
  COUNT.passes = 0
  COUNT.laidOutMs = 0
  COUNT.by.clear()
  COUNT.members.clear()
  COUNT.boxes.clear()
  COUNT.searches.length = 0
  // (one lay of every page, each timed, its pair told to the count of members)
  const pages = []
  let layMs = 0
  for (const [i, x] of inputs.entries()) {
    COUNT.pair = x.pair
    COUNT.page = x.n
    const t0 = performance.now()
    pages.push(counted.layPage(...args[i]))
    layMs += performance.now() - t0
  }
  const same = new Map(inputs.map((x, i) => [`${x.pair}\t${x.n}`, { bytes: pageBytes(pages[i]), digest: digestOf(pageBytes(pages[i])) }]))
  compare('head -> the counting copy', before.head, same)
  console.log(`calls, one lay of every page: advance ${n.advance}, ink ${n.ink}, holds ${n.holds}, ready ${n.ready}, breakLines ${COUNT.breaks}`)
  console.log('layoutAt by the innermost fill context it runs in, one lay of every page (the counting copy, timed: its times read as shares):')
  console.log('  context        calls       ms  again  onlyLead  +sameSlots  +sameBreaks, none opened (candidates)  their whole lays\' ms')
  for (const [name, c] of COUNT.by)
    console.log(`  ${name.padEnd(12)} ${String(c.calls).padStart(7)} ${c.ms.toFixed(0).padStart(8)} ${String(c.again).padStart(6)} ${String(c.onlyLead).padStart(9)} ${String(c.sameSlots).padStart(11)} ${String(c.reusable).padStart(12)} (${((100 * c.reusable) / (c.calls || 1)).toFixed(1)} % of its calls) ${c.reusableMs.toFixed(0).padStart(8)}`)
  const pct = (ms) => `${((100 * ms) / layMs).toFixed(1)} % of layPage`
  console.log(`the counting copy's lay of every page: ${layMs.toFixed(0)} ms; laidOut in all ${COUNT.laidOutMs.toFixed(0)} ms (${pct(COUNT.laidOutMs)})`)
  for (const [name, c] of COUNT.by) {
    if (name === 'none') continue
    console.log(`  ${name}: laidOut in its lays ${c.laidOutMs.toFixed(0)} ms (${pct(c.laidOutMs)}); in the ${c.dropped} lays it did not keep ${c.droppedLaidOutMs.toFixed(0)} ms (${pct(c.droppedLaidOutMs)})`)
    if (c.first)
      console.log(`  ${name}: its unit's first lay ${c.first} times, ${c.firstMs.toFixed(0)} ms (${pct(c.firstMs)}); at the fit's state but its box ${c.firstState}; placed as the fit left it (baselines, slots, items and their places) ${c.firstSame}, ${c.firstSameMs.toFixed(0)} ms (${pct(c.firstSameMs)})`)
  }
  // (the fill leadings' searches: tries a search, by its unit's kind; the shape of its leadings, each a step on from the last in
  // one direction or not; the searches whose leading kept is their first try's, or their fitted one)
  const S = COUNT.searches
  const q = (xs, p) => (xs.length ? [...xs].sort((x, y) => x - y)[Math.min(xs.length - 1, Math.ceil(p * xs.length) - 1)] : 0)
  const spread = (xs) => `median ${q(xs, 0.5)}, p90 ${q(xs, 0.9)}, max ${Math.max(0, ...xs)}`
  const ms = S.reduce((x, y) => x + y.ms, 0)
  console.log(`fill leadings' searches: ${S.length}, ${ms.toFixed(0)} ms (${((100 * ms) / layMs).toFixed(1)} % of layPage); tries a search: ${spread(S.map((x) => x.tries.length))}`)
  const kinds = new Map()
  for (const x of S) kinds.set(x.kind, [...(kinds.get(x.kind) ?? []), x])
  for (const [kind, xs] of [...kinds].sort((a, b) => b[1].length - a[1].length)) {
    const kms = xs.reduce((a, b) => a + b.ms, 0)
    console.log(`  ${kind.padEnd(22)} ${String(xs.length).padStart(6)} searches, ${kms.toFixed(0).padStart(6)} ms; tries: ${spread(xs.map((x) => x.tries.length))}`)
  }
  const steps = (t) => t.slice(1).map((v, i) => Math.sign(v - t[i]))
  const oneWay = S.filter((x) => new Set(steps(x.tries).filter(Boolean)).size <= 1).length
  const once = S.filter((x) => x.tries.length === 1).length
  const atFirst = S.filter((x) => x.tries.length && x.kept === x.tries[0]).length
  const atFit = S.filter((x) => x.kept === x.lo).length
  const none = S.filter((x) => x.kept === null).length
  console.log(`  shape: ${oneWay} searches' leadings run one way (or one try), ${S.length - oneWay} go back and forth; ${once} tried once; ${atFirst} keep their first try's leading, ${atFit} their fitted one, ${none} none`)
  for (const [kind, k] of COUNT.boxes)
    console.log(`boxes, ${kind}: ${k.calls} calls, ${k.hits} found (runs, lines or floors) on ${k.pages.size} of ${inputs.length} pages, ${k.pairs.size} pairs${k.pairs.size ? `: ${[...k.pairs].slice(0, 12).join(' ')}` : ''}`)
  const fits = [...COUNT.members.values()].reduce((x, y) => x + y, 0)
  console.log(`members: ${fits} layMember calls for ${COUNT.members.size} members (pair, ord) over ${inputs.length} pages, ${(fits / COUNT.members.size).toFixed(2)} a member; fillPass ${COUNT.passes} calls, ${(COUNT.passes / inputs.length).toFixed(2)} a page`)
}

// The timing
const roundOfArm = (k) => {
  globalThis.gc?.()
  return laysOfArm(k)
}
const laysOfArm = (k) => {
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
  const names = PROFILE ? [arg('profile-arm') ?? 'head'] : !arms.base ? ['head'] : ['base', 'head']
  const order = armOrder(names, ROUNDS, WARM)
  for (const a of order.warm) roundOfArm(a)
  let session = null
  if (PROFILE) {
    const { Session } = await import('node:inspector/promises')
    session = new Session()
    session.connect()
    await session.post('Profiler.enable')
    await session.post('Profiler.setSamplingInterval', { interval: 100 })
  }
  // (under the profiler each round is a profile of its own, started after the round's forced collection and stopped after its
  // last lay, the rounds' profiles merged: the whole-heap collection before each round, sampled, read as the lay's own time
  // (2602.23285v2-ja: 13 % of the profile the collector's; 93 % of a two-page one), and with no collection between the rounds
  // the ones it spares fall in the lays (26 %); outside the profile, 6 %)
  const profiles = []
  const timedRound = async (k) => {
    if (!session) return roundOfArm(k)
    globalThis.gc?.()
    await session.post('Profiler.start')
    const times = laysOfArm(k)
    profiles.push((await session.post('Profiler.stop')).profile)
    return times
  }
  const rounds = Object.fromEntries(names.map((k) => [k, []]))
  const pagesAll = Object.fromEntries(names.map((k) => [k, []]))
  const totals = []
  for (const a of order.timed) {
    const times = await timedRound(a)
    const r = roundOf(times)
    rounds[a].push(r)
    pagesAll[a].push(times)
    totals.push(r.total)
  }
  if (session) {
    const profile = mergeProfiles(profiles)
    session.disconnect()
    writeFileSync(PROFILE, JSON.stringify(profile))
    const top = topOfProfile(profile, 20, ROOT, locate)
    console.log(`CPU profile of the ${names[0]}'s ${ROUNDS} rounds: ${PROFILE}, ${f(top.all, 0)} ms sampled; the 20 functions of the most self time:`)
    console.log('   self ms   share  total ms  function')
    for (const r of top.rows) console.log(`  ${f(r.self).padStart(8)}  ${f(100 * r.share).padStart(5)}%  ${f(r.total).padStart(8)}  ${r.key}`)
    const shares = sharesOfProfile(profile, ['layPage', ...(arg('functions')?.split(',') ?? ['fillLeadsOf', 'fillPage'])], 'layPage')
    const lay = shares.get('layPage') ?? Number.NaN
    console.log(`  each function's total, the samples with it on their stack under layPage, against layPage's ${f(lay, 0)} ms:`)
    for (const [name, ms] of shares) if (name !== 'layPage') console.log(`    ${name}: ${f(ms, 0)} ms, ${f((100 * ms) / lay)} % of layPage`)
  }
  console.log(`timing: ${WARM} warm-up rounds an arm, ${ROUNDS} rounds an arm (${order.timed.map((a) => (a === 'base' ? 'A' : 'B')).join('')}${names.length === 2 ? ': A base, B head' : ''}), ${inputs.length} pages a round${globalThis.gc ? `, a GC before each round${PROFILE ? ', outside the profile' : ''}` : ' (no --expose-gc: no GC between rounds)'}`)
  const summaries = {}
  for (const a of names) {
    const s = (summaries[a] = armSummary(rounds[a]))
    console.log(`  ${a}: total ${f(s.total)} ms (range ${f(s.min)}-${f(s.max)}), a page p50 ${f(s.p50, 2)}, p95 ${f(s.p95, 2)}, p99 ${f(s.p99, 2)} ms`)
  }
  if (summaries.base && summaries.head) {
    const c = compareArms(summaries.base, summaries.head)
    console.log(`  head against base: ${c.delta >= 0 ? '+' : ''}${f(c.delta)} ms, ${c.change >= 0 ? '+' : ''}${f(100 * c.change)} %, ${c.beyondNoise ? 'beyond' : 'within'} the two spreads (${f(summaries.base.spread)} + ${f(summaries.head.spread)} ms)`)
    const p = pairedChange(order.timed, totals, 'base', 'head')
    const pc = (x) => `${x >= 0 ? '+' : ''}${f(100 * x)} %`
    console.log(`  paired, each ABBA half's head against its base: median ${pc(p.median)} (range ${pc(p.min)} to ${pc(p.max)}, ${p.pairs} pairs)`)
  }
  // (the slowest pages of the last arm named, by their median over its rounds: where a page's time goes is read by --profile)
  const last = pagesAll[names.at(-1)]
  const per = inputs.map((x, i) => ({ x, ms: median(last.map((r) => r[i])) }))
  per.sort((p, q) => q.ms - p.ms)
  console.log(`  the ${names.at(-1)}'s slowest pages: ${per.slice(0, 5).map((p) => `${p.x.pair} p${p.x.n} ${f(p.ms)} ms`).join(', ')}`)
}

// The comparisons again, after the timing: a lay that changed its own output across rounds is a failure of its own
const after = Object.fromEntries(Object.entries(arms).map(([k, arm]) => [k, digestsOf(arm, calls[k])]))
for (const k of Object.keys(arms)) compare(`${k} before -> after the timing`, before[k], after[k])
// (the exit code set, not exited with: a report piped to a slow reader is written whole before the process ends)
if (unread.length) console.log(`lay-bench: ${unread.length} of the pairs asked not read (${unread.join(', ')}): the run fails`)
process.exitCode = failed ? 1 : 0
