// lab/typeset/lay-bench-lib.mjs: the pure half of the lay bench (lab/typeset/lay-bench.mjs), held by
// tests/scripts/lay-bench.test.ts: a Page's bytes and digest, the first place two Pages differ, the order the arms are run in,
// a round's percentiles and the summary of an arm's rounds. No file is read and no process run here.
import { createHash } from 'node:crypto'
import { median, spread } from '../release-check/perf.mjs'

/**
 * A Page's bytes for comparison: JSON, with what JSON would fold stated apart (NaN, the infinities and -0 as tagged strings,
 * a Map or a Set as its entries, `undefined` inside an array as a tag), so that a change between two of them is a change of
 * bytes
 */
export function pageBytes(page) {
  return JSON.stringify(page, function (_k, v) {
    if (v === undefined && Array.isArray(this)) return '#undefined'
    if (typeof v === 'number' && (!Number.isFinite(v) || Object.is(v, -0))) return `#num:${Object.is(v, -0) ? '-0' : String(v)}`
    if (v instanceof Map) return { '#map': [...v.entries()] }
    if (v instanceof Set) return { '#set': [...v.values()] }
    return v
  })
}
export const digestOf = (bytes) => createHash('sha256').update(bytes).digest('hex')

/**
 * The first place two parsed Pages differ, as a path and the two values there (null where they are equal), an object's keys in
 * another order a difference too (its bytes are others). A member is named
 * by its index and, where it states them, its ord and id, so that the report says which member moved
 */
export function firstDiff(a, b, path = '') {
  if (Object.is(a, b)) return null
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null || Array.isArray(a) !== Array.isArray(b))
    return { path: path || '(root)', a, b }
  if (Array.isArray(a)) {
    const n = Math.max(a.length, b.length)
    for (let i = 0; i < n; i++) {
      if (i >= a.length || i >= b.length) return { path: `${path}.length`, a: a.length, b: b.length }
      const d = firstDiff(a[i], b[i], `${path}[${i}]${memberTag(a[i])}`)
      if (d) return d
    }
    return null
  }
  const keys = [...new Set([...Object.keys(a), ...Object.keys(b)])]
  for (const k of keys) {
    if (!(k in a) || !(k in b)) return { path: `${path}.${k}`, a: k in a ? a[k] : '(absent)', b: k in b ? b[k] : '(absent)' }
    const d = firstDiff(a[k], b[k], `${path}.${k}`)
    if (d) return d
  }
  // (the same values in another order of keys serialise to other bytes: the digests differ and the report must say where)
  const ka = Object.keys(a),
    kb = Object.keys(b)
  if (ka.some((k, i) => k !== kb[i])) return { path: `${path || '(root)'} (key order)`, a: ka, b: kb }
  return null
}
const memberTag = (x) =>
  x && typeof x === 'object' && !Array.isArray(x) && (x.ord !== undefined || x.id !== undefined)
    ? `{${[x.ord !== undefined ? `ord ${x.ord}` : '', x.id !== undefined ? `id ${String(x.id).slice(0, 16)}` : ''].filter(Boolean).join(', ')}}`
    : ''
/** a value cut short for a report line */
export const shortOf = (v) => {
  const s = typeof v === 'string' ? JSON.stringify(v) : JSON.stringify(v) ?? String(v)
  return s.length > 120 ? `${s.slice(0, 117)}...` : s
}

/**
 * The order the arms run in: `warm` rounds then `rounds` rounds of each arm. Two arms interleave ABBA (warm-up BAAB), so that
 * a drift of the machine over the run falls on both alike; one arm runs alone
 */
export function armOrder(arms, rounds, warm) {
  if (arms.length === 1) return { warm: Array(warm).fill(arms[0]), timed: Array(rounds).fill(arms[0]) }
  if (arms.length !== 2) throw new Error('one or two arms')
  const [a, b] = arms
  const cycle = (n, first, second) => {
    const out = []
    for (let i = 0; out.length < 2 * n; i++) out.push(...(i % 2 === 0 ? [first, second] : [second, first]))
    return out
  }
  return { warm: cycle(warm, b, a), timed: cycle(rounds, a, b) }
}

/** the nearest-rank q-th percentile (0 to 100) of a list */
export function rank(values, q) {
  const s = [...values].sort((x, y) => x - y)
  if (!s.length) return Number.NaN
  return s[Math.max(0, Math.ceil((q / 100) * s.length) - 1)]
}
/** one round of an arm: every page's time (ms) summed, and the pages' p50, p95, p99 */
export const roundOf = (times) => ({ total: times.reduce((x, y) => x + y, 0), p50: rank(times, 50), p95: rank(times, 95), p99: rank(times, 99) })
/** an arm's rounds: each statistic's median over the rounds, the totals' range */
export function armSummary(rounds) {
  const of = (k) => rounds.map((r) => r[k])
  const totals = of('total')
  return {
    rounds: rounds.length,
    total: median(totals),
    min: Math.min(...totals),
    max: Math.max(...totals),
    spread: spread(totals),
    p50: median(of('p50')),
    p95: median(of('p95')),
    p99: median(of('p99')),
  }
}
/**
 * Two arms' summaries compared by the speed check's rule (lab/release-check/perf.mjs): their medians differ only past the two
 * spreads added; `change` the second's median against the first's
 */
export function compareArms(base, head) {
  const delta = head.total - base.total
  return { delta, change: delta / base.total, beyondNoise: Math.abs(delta) > base.spread + head.spread }
}

/**
 * The paired reading of two interleaved arms: the timed order cut in twos (each one round of either arm, ABBA's halves), each
 * pair's change of the second arm's total against the first's; their median and range. A drift of the machine over the run
 * moves both rounds of a pair alike, which the spreads of the two arms' totals count twice
 */
export function pairedChange(order, totals, first, second) {
  const changes = []
  for (let i = 0; i + 1 < order.length; i += 2) {
    const a = order[i] === first ? totals[i] : totals[i + 1]
    const b = order[i] === second ? totals[i] : totals[i + 1]
    changes.push(b / a - 1)
  }
  return { median: median(changes), min: Math.min(...changes), max: Math.max(...changes), pairs: changes.length }
}

/**
 * Several CPU profiles (V8's, as the inspector's Profiler.stop gives them) as one: each later one's nodes renumbered past the
 * ones before and its root (`nodes[0]`, where DevTools reads a profile's tree from) made the first's, its root's children the
 * first root's too, their samples and time deltas one after the other. The first delta of each later profile, the time from
 * the one before's end (what ran between them, outside the profiles), is read as none: a sample's time is the delta to the next
 */
export function mergeProfiles(profiles) {
  const nodes = [],
    samples = [],
    timeDeltas = []
  let base = 0
  for (const [i, p] of profiles.entries()) {
    const off = base,
      root = p.nodes[0]?.id
    const idOf = (id) => (i > 0 && id === root ? nodes[0].id : id + off)
    for (const x of p.nodes) {
      base = Math.max(base, x.id + off)
      const children = x.children?.map(idOf)
      if (i > 0 && x.id === root) nodes[0] = { ...nodes[0], children: [...(nodes[0].children ?? []), ...(children ?? [])] }
      else nodes.push({ ...x, id: idOf(x.id), ...(children ? { children } : {}) })
    }
    for (const s of p.samples) samples.push(idOf(s))
    p.timeDeltas.forEach((d, j) => timeDeltas.push(i > 0 && j === 0 ? 0 : d))
  }
  return { nodes, startTime: profiles[0]?.startTime ?? 0, endTime: profiles.at(-1)?.endTime ?? 0, samples, timeDeltas }
}

/**
 * The self and total time of each function of a V8 CPU profile (node:inspector's Profiler.stop), in ms, keyed by name, file
 * and line (`locate(url, line)`: where a bundled function stands, else null); the `n` with the most self time. A function on
 * a sample's stack more than once counts once in its total
 */
export function topOfProfile(profile, n = 20, root = '', locate = () => null) {
  const byId = new Map(profile.nodes.map((x) => [x.id, x]))
  const parent = new Map()
  for (const x of profile.nodes) for (const c of x.children ?? []) parent.set(c, x.id)
  const keyOf = (x) => {
    const f = x.callFrame
    const at = locate(f.url, f.lineNumber)
    if (at) return `${f.functionName || '(anonymous)'} ${at}`
    const url = f.url.startsWith('file://') ? decodeURIComponent(f.url.slice(7)) : f.url
    return `${f.functionName || '(anonymous)'} ${root && url.startsWith(root) ? url.slice(root.length + 1) : url}:${f.lineNumber + 1}`
  }
  const self = new Map(),
    total = new Map()
  let all = 0
  const { samples, timeDeltas } = profile
  for (let i = 0; i < samples.length; i++) {
    // (a sample's time is the delta to the next sample: V8's own reading)
    const dt = (timeDeltas[i + 1] ?? 0) / 1000
    all += dt
    let id = samples[i]
    const leaf = keyOf(byId.get(id))
    self.set(leaf, (self.get(leaf) ?? 0) + dt)
    const seen = new Set()
    while (id !== undefined) {
      const k = keyOf(byId.get(id))
      if (!seen.has(k)) {
        seen.add(k)
        total.set(k, (total.get(k) ?? 0) + dt)
      }
      id = parent.get(id)
    }
  }
  const rows = [...self.entries()]
    .sort((x, y) => y[1] - x[1])
    .slice(0, n)
    .map(([key, ms]) => ({ key, self: ms, total: total.get(key) ?? ms, share: all ? ms / all : 0 }))
  return { all, rows }
}

/**
 * The time of the samples of a V8 CPU profile with a function of each name on their stack (any file, a name on the stack more
 * than once counted once), in ms: a function's share of the time, its callees in it. With `under`, a function counts only in
 * the samples where it stands under a function of that name (`under` itself where it is on the stack): the time it takes inside
 * that one, not beside it
 */
export function sharesOfProfile(profile, names, under = null) {
  const byId = new Map(profile.nodes.map((x) => [x.id, x]))
  const parent = new Map()
  for (const x of profile.nodes) for (const c of x.children ?? []) parent.set(c, x.id)
  const out = new Map(names.map((n) => [n, 0]))
  const { samples, timeDeltas } = profile
  for (let i = 0; i < samples.length; i++) {
    const dt = (timeDeltas[i + 1] ?? 0) / 1000
    // (the names on the stack, leaf first, up to the outermost `under`: those past it are beside it, not in it)
    const stack = []
    for (let id = samples[i]; id !== undefined; id = parent.get(id)) stack.push(byId.get(id).callFrame.functionName)
    const top = under === null ? stack.length : stack.lastIndexOf(under) + 1
    for (const name of new Set(stack.slice(0, top))) if (out.has(name)) out.set(name, out.get(name) + dt)
  }
  return out
}
