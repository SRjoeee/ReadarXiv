// The readiness measurement's runner and reading (run.mjs `ready:`): when a laid page can be read and worked with, not only
// when it is drawn. A change that brings the first frame forward and leaves a page unfound, unselectable or unread for longer
// is no gain; this reads each moment beside the frame's.
//
//   node packages/reader/e2e/ready.mjs sum <lines.jsonl>…
//     each moment's median, p95 and failure rate, by CPU rate, cache and ask (the opening page, a jump), with the share of
//     moments that came while the page met the view
//   node packages/reader/e2e/ready.mjs ab --a=<checkout> --b=<checkout> [--rounds=2] [--out=<dir>]
//     two checkouts of the repository measured against each other, interleaved A B B A a round (the machine's other load falls
//     on both alike), each run `run.mjs --only=ready: the readiness` with AXT_READY_OUT set (the lab papers and the served
//     faces from the environment, as run.mjs reads them); then each moment's paired difference B - A, page by page and run
//     by run (the same paper, rate, cache and page, the n-th A beside the n-th B)
//   node packages/reader/e2e/ready.mjs pair <dir>
//     the reading of an `ab` run's directory again
import { spawnSync } from 'node:child_process'
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

/** the moments (run.mjs READY_WHAT), and beside them the left pane's drawing of the page (a guard: not asked where it was
 *  drawn and held before the ask, waited for past the right's readiness where it was not) and the composer's lay of it (where the wait before the drawing goes) */
const WHAT = ['paint', 'find', 'select', 'highlight', 'links', 'reader', 'left', 'laid']
/** the overlay's own stages of the page's drawing (composer timings: the translation's drawing, the crops, the text layer and
 *  its links, the whole), read beside the moments as each row gives them */
const STAGES = ['svgMs', 'cropsMs', 'textMs', 'overlayMs']
const argOf = (n) => process.argv.find((a) => a.startsWith(`--${n}=`))?.slice(n.length + 3) ?? null
const [mode, ...rest] = process.argv.slice(2).filter((a) => !a.startsWith('--'))

/** a row with its stages read as moments of their own (no view, no failure of their own) */
const withStages = (r) => ({
  ...r,
  got: {
    ...r.got,
    ...Object.fromEntries(STAGES.map((k) => [k, r.stages?.[k] == null ? null : { ms: r.stages[k], inView: null }])),
  },
})
const linesOf = (f) =>
  readFileSync(f, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((l) => withStages(JSON.parse(l)))
const q = (xs, p) => {
  if (!xs.length) return null
  const s = [...xs].sort((a, b) => a - b)
  const i = (s.length - 1) * p
  const lo = Math.floor(i)
  return s[lo] + (s[Math.ceil(i)] - s[lo]) * (i - lo)
}
const r1 = (x) => (x === null ? null : Math.round(x * 10) / 10)
/** whether row `r` asks moment `w`: a page with no links is not asked for them, and the left's drawing only of a page the left
 *  did not hold before the ask (a row before `leftBefore` was read: where it came) */
const asks = (r, w) =>
  w === 'links' ? !!r.links : w === 'left' ? r.leftBefore === false || (r.leftBefore == null && !!r.got?.left) : true
const failed = (r, w) => r.failures.some((f) => f.startsWith(`${w} `))
/** the moments read in the page's text layer: their time stands only where the acts ran on that same layer */
const IN_LAYER = ['find', 'select', 'reader']
/** whether row `r`'s time of moment `w` was held to the browser on the layer it was read in (a redrawn page's was not: its
 *  acts met a later drawing's layer; counted apart as `redrawn`) */
const verified = (r, w) => !(IN_LAYER.includes(w) && r.acts?.same === false)
/** a row whose page met an error (its own, or the browser's in that paper's run: a run that would fail the gate): failed in every
 *  moment, its times in no percentile and no pair */
const errored = (r) => !!r.error || (r.errors?.length ?? 0) > 0
const groupKey = (r) => `${r.rate}x ${r.cache} ${r.kind}`

/** each moment by group: median, p95, failure rate, the share in view */
function sum(rows) {
  const groups = new Map()
  for (const r of rows) {
    const k = groupKey(r)
    if (!groups.has(k)) groups.set(k, [])
    groups.get(k).push(r)
    const all = `${r.rate}x all`
    if (!groups.has(all)) groups.set(all, [])
    groups.get(all).push(r)
  }
  const out = {}
  for (const [k, rs] of [...groups].sort(([a], [b]) => a.localeCompare(b))) {
    // (`redrawn`: pages whose text layer was made again between the moments and the acts, a later drawing's)
    out[k] = { pages: rs.length, redrawn: rs.filter((r) => r.acts?.same === false).length }
    for (const w of [...WHAT, ...STAGES]) {
      const asked = rs.filter((r) => asks(r, w))
      const ms = asked
        .filter((r) => r.got?.[w] && !failed(r, w) && verified(r, w) && !errored(r))
        .map((r) => r.got[w].ms)
      const inView = asked.filter((r) => r.got?.[w]).map((r) => r.got[w].inView)
      out[k][w] = {
        n: asked.length,
        p50: r1(q(ms, 0.5)),
        p95: r1(q(ms, 0.95)),
        fail: asked.length ? r1((100 * asked.filter((r) => failed(r, w) || errored(r)).length) / asked.length) : null,
        inView: inView.length ? r1((100 * inView.filter(Boolean).length) / inView.length) : null,
      }
      // (the wait past the frame: how long after the drawing this moment came; a stage is a duration, no moment: none)
      if (STAGES.includes(w)) continue
      const past = asked
        .filter((r) => r.got?.[w] && r.got.paint && !failed(r, w) && verified(r, w) && !errored(r))
        .map((r) => r.got[w].ms - r.got.paint.ms)
      out[k][w].pastPaintP50 = r1(q(past, 0.5))
      out[k][w].pastPaintP95 = r1(q(past, 0.95))
    }
  }
  return out
}
function printSum(s) {
  const head = ['group', 'pages (redrawn)', ...WHAT.map((w) => `${w} p50/p95 fail% view%`)]
  console.log(head.join(' | '))
  for (const [k, g] of Object.entries(s))
    console.log(
      [
        k,
        `${g.pages} (${g.redrawn})`,
        ...WHAT.map((w) => `${g[w].p50 ?? '-'}/${g[w].p95 ?? '-'} ${g[w].fail ?? '-'} ${g[w].inView ?? '-'}`),
      ].join(' | '),
    )
  console.log(`\ngroup | ${STAGES.map((w) => `${w} p50/p95`).join(' | ')}`)
  for (const [k, g] of Object.entries(s))
    console.log([k, ...STAGES.map((w) => `${g[w].p50 ?? '-'}/${g[w].p95 ?? '-'}`)].join(' | '))
}

/** the paired differences B - A of each moment: run a-<i> beside b-<i> (by the files' number, never their place: a file
 *  missing shifts no other), page by page. Its interval resamples whole rounds (`ab` writes two runs a side a round, A B B A:
 *  round floor(i / 2)), never pages alone: a run's pages share its machine's moment, so pages resampled one by one would make
 *  an interval narrower than the rounds repeated show */
function pair(aRuns, bRuns) {
  const key = (r) => `${r.name}|${r.rate}|${r.cache}|${r.kind}|${r.n}`
  const diffs = {}
  for (const [i, aRun] of aRuns) {
    const bRun = bRuns.get(i)
    if (!bRun) continue
    const b = new Map(bRun.map((r) => [key(r), r]))
    for (const a of aRun) {
      const o = b.get(key(a))
      if (!o) continue
      for (const w of [...WHAT, ...STAGES]) {
        if (!asks(a, w) || !a.got?.[w] || !o.got?.[w] || failed(a, w) || failed(o, w)) continue
        if (!verified(a, w) || !verified(o, w) || errored(a) || errored(o)) continue
        const g = `${a.rate}x ${a.cache}`
        diffs[g] ??= {}
        diffs[g][w] ??= new Map()
        const round = Math.floor(i / 2)
        if (!diffs[g][w].has(round)) diffs[g][w].set(round, [])
        diffs[g][w].get(round).push(o.got[w].ms - a.got[w].ms)
      }
    }
  }
  const out = {}
  for (const [g, ws] of Object.entries(diffs)) {
    out[g] = {}
    for (const [w, byRound] of Object.entries(ws)) {
      const rounds = [...byRound.keys()].sort((x, y) => x - y).map((k) => byRound.get(k))
      const d = rounds.flat()
      // (a bootstrap of the median's 95% interval over whole rounds, a seeded generator: the same lines read the same)
      let seed = 1
      const rand = () => {
        // (exact in 32 bits: the product's low bits, then mod 2^31; a float product past 2^53 drops them)
        seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff
        return seed / 2 ** 31
      }
      const meds = []
      for (let k = 0; k < 2000; k++)
        meds.push(
          q(
            rounds.flatMap(() => rounds[Math.floor(rand() * rounds.length)]),
            0.5,
          ),
        )
      out[g][w] = {
        pairs: d.length,
        median: r1(q(d, 0.5)),
        mean: r1(d.reduce((x, y) => x + y, 0) / d.length),
        rounds: rounds.length,
        roundMedians: rounds.map((x) => r1(q(x, 0.5))),
        ci95: [r1(q(meds, 0.025)), r1(q(meds, 0.975))],
        bFaster: d.filter((x) => x < 0).length,
        bSlower: d.filter((x) => x > 0).length,
      }
    }
  }
  return out
}
function readAb(dir) {
  const files = readdirSync(dir)
    .filter((f) => /^[ab]-\d+\.jsonl$/.test(f))
    .sort((x, y) => Number(x.slice(2, -6)) - Number(y.slice(2, -6)))
  const runs = { a: new Map(), b: new Map() }
  for (const f of files) runs[f[0]].set(Number(f.slice(2, -6)), linesOf(join(dir, f)))
  const alone = [...runs.a.keys()].filter((i) => !runs.b.has(i)).map((i) => `a-${i}`)
  alone.push(...[...runs.b.keys()].filter((i) => !runs.a.has(i)).map((i) => `b-${i}`))
  console.log(
    `A: ${runs.a.size} runs; B: ${runs.b.size} runs (${dir})${alone.length ? `; unpaired: ${alone.join(', ')}` : ''}`,
  )
  console.log('\nA')
  const sa = sum([...runs.a.values()].flat())
  printSum(sa)
  console.log('\nB')
  const sb = sum([...runs.b.values()].flat())
  printSum(sb)
  const d = pair(runs.a, runs.b)
  console.log(
    "\nB - A, paired (ms): median [95% bootstrap over rounds] (pairs in rounds: each round's median; B faster / slower)",
  )
  for (const [g, ws] of Object.entries(d))
    console.log(
      `${g}: ${Object.entries(ws)
        .map(
          ([w, x]) =>
            `${w} ${x.median} [${x.ci95.join(', ')}] (${x.pairs} in ${x.rounds} rounds: ${x.roundMedians.join(' ')}; ${x.bFaster}/${x.bSlower})`,
        )
        .join(' | ')}`,
    )
  writeFileSync(join(dir, 'summary.json'), `${JSON.stringify({ a: sa, b: sb, paired: d }, null, 1)}\n`)
}

if (mode === 'sum') {
  const s = sum(rest.flatMap(linesOf))
  printSum(s)
} else if (mode === 'pair') readAb(resolve(rest[0]))
else if (mode === 'ab') {
  const a = argOf('a'),
    b = argOf('b')
  if (!a || !b) throw new Error('ab: --a=<checkout> and --b=<checkout>')
  const rounds = Number(argOf('rounds') ?? 2)
  const out = resolve(argOf('out') ?? `ready-ab-${Date.now()}`)
  mkdirSync(out, { recursive: true })
  // (a fresh directory: the runs append, so another comparison's files there would be read as this one's)
  const held = readdirSync(out).filter((f) => /^[ab]-\d+\.jsonl$/.test(f))
  if (held.length)
    throw new Error(`ab: ${out} already holds runs (${held.slice(0, 3).join(', ')}…): give a fresh --out`)
  const count = { a: 0, b: 0 }
  for (let i = 0; i < rounds; i++)
    for (const side of ['a', 'b', 'b', 'a']) {
      const file = join(out, `${side}-${count[side]++}.jsonl`)
      const dir = resolve(side === 'a' ? a : b)
      console.log(`${new Date().toISOString()} round ${i + 1}: ${side} (${dir}) -> ${file}`)
      const r = spawnSync(process.execPath, [join(dir, 'packages/reader/e2e/run.mjs'), '--only=ready: the readiness'], {
        cwd: dir,
        env: { ...process.env, AXT_READY_OUT: file },
        stdio: ['ignore', 'pipe', 'inherit'],
        encoding: 'utf8',
      })
      for (const l of r.stdout.split('\n')) if (/^(ok|FAIL) /.test(l)) console.log(l)
      if (r.status !== 0) throw new Error(`${side} run ${i + 1} exited ${r.status}`)
    }
  readAb(out)
} else {
  console.log(
    'node packages/reader/e2e/ready.mjs sum <lines.jsonl>… | ab --a=<dir> --b=<dir> [--rounds=2] [--out=<dir>] | pair <dir>',
  )
  process.exit(2)
}
