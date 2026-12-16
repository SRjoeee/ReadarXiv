// @vitest-environment node
// The lay bench's pure half (lab/typeset/lay-bench-lib.mjs): a Page's bytes tell apart what JSON folds, the first difference
// names the member, two arms run interleaved ABBA after a BAAB warm-up, a round's percentiles are nearest-rank, two arms differ
// only past their two spreads, and a CPU profile's self and total times are read as V8 states them.
import { describe, expect, it } from 'vitest'
import { armOrder, armSummary, compareArms, type CpuProfile, digestOf, firstDiff, mergeProfiles, pageBytes, pairedChange, rank, roundOf, sharesOfProfile, topOfProfile } from '../../lab/typeset/lay-bench-lib.mjs'

describe('pageBytes', () => {
  it('tells apart what JSON.stringify folds into one', () => {
    expect(pageBytes({ x: 0 })).not.toBe(pageBytes({ x: -0 }))
    expect(pageBytes({ x: Number.NaN })).not.toBe(pageBytes({ x: null }))
    expect(pageBytes({ x: Number.POSITIVE_INFINITY })).not.toBe(pageBytes({ x: null }))
    expect(pageBytes({ x: new Set([1]) })).not.toBe(pageBytes({ x: new Set([2]) }))
    expect(pageBytes({ x: new Map([[1, 2]]) })).not.toBe(pageBytes({ x: new Map([[1, 3]]) }))
  })
  it('tells an undefined entry of a tuple from a null one (a link drawn with no border: lay/links.ts drawnOf)', () => {
    expect(pageBytes({ link: [1, undefined] })).not.toBe(pageBytes({ link: [1, null] }))
    expect(digestOf(pageBytes([undefined]))).not.toBe(digestOf(pageBytes([null])))
  })
  it('gives equal pages equal digests', () => {
    expect(digestOf(pageBytes({ a: [1, 2], b: 'c' }))).toBe(digestOf(pageBytes({ a: [1, 2], b: 'c' })))
  })
})

describe('firstDiff', () => {
  it('is null for equal values', () => {
    expect(firstDiff({ a: [1, { b: 2 }] }, { a: [1, { b: 2 }] })).toBeNull()
  })
  it('names the member by its index, ord and id, and the field that moved', () => {
    const a = { members: [{ ord: 3, id: 'u1', lines: [[1, 2]] }, { ord: 4, id: 'u2', lines: [[5, 6]] }] }
    const b = { members: [{ ord: 3, id: 'u1', lines: [[1, 2]] }, { ord: 4, id: 'u2', lines: [[5, 7]] }] }
    expect(firstDiff(a, b)).toEqual({ path: '.members[1]{ord 4, id u2}.lines[0][1]', a: 6, b: 7 })
  })
  it('says a length or a key one side lacks', () => {
    expect(firstDiff({ a: [1] }, { a: [1, 2] })).toEqual({ path: '.a.length', a: 1, b: 2 })
    expect(firstDiff({ a: 1 }, { a: 1, b: 2 })).toEqual({ path: '.b', a: '(absent)', b: 2 })
  })
  it('names an object whose keys come in another order, the values equal', () => {
    expect(firstDiff({ m: [{ page: 1, wait: 2 }] }, { m: [{ wait: 2, page: 1 }] })).toEqual({ path: '.m[0] (key order)', a: ['page', 'wait'], b: ['wait', 'page'] })
    expect(firstDiff({ a: 1, b: 2 }, { b: 2, a: 1 })?.path).toBe('(root) (key order)')
    expect(firstDiff({ a: 1, b: { c: 1 } }, { b: { c: 2 }, a: 1 })?.path).toBe('.b.c')
  })
})

describe('armOrder', () => {
  it('interleaves two arms ABBA after a BAAB warm-up', () => {
    const o = armOrder(['A', 'B'], 8, 2)
    expect(o.warm.join('')).toBe('BAAB')
    expect(o.timed.join('')).toBe('ABBAABBAABBAABBA')
    expect(o.timed.filter((x) => x === 'A')).toHaveLength(8)
  })
  it('runs the warm-up rounds asked of each arm, an odd count too', () => {
    const w = armOrder(['A', 'B'], 8, 3).warm
    expect(w.filter((x) => x === 'A')).toHaveLength(3)
    expect(w.filter((x) => x === 'B')).toHaveLength(3)
  })
  it('runs one arm alone', () => {
    expect(armOrder(['A'], 8, 2)).toEqual({ warm: ['A', 'A'], timed: Array(8).fill('A') })
  })
})

describe('the statistics', () => {
  it('reads a percentile by nearest rank', () => {
    const xs = Array.from({ length: 20 }, (_, i) => i + 1)
    expect(rank(xs, 50)).toBe(10)
    expect(rank(xs, 95)).toBe(19)
    expect(rank(xs, 99)).toBe(20)
    expect(roundOf([3, 1, 2])).toEqual({ total: 6, p50: 2, p95: 3, p99: 3 })
  })
  it('compares two arms by their medians against their two spreads', () => {
    const r = (total: number) => ({ total, p50: 1, p95: 1, p99: 1 })
    const base = armSummary([r(100), r(102), r(98)])
    expect(base).toMatchObject({ rounds: 3, total: 100, min: 98, max: 102, spread: 4 })
    const near = armSummary([r(97), r(99), r(95)])
    expect(compareArms(base, near).beyondNoise).toBe(false)
    const far = armSummary([r(80), r(81), r(79)])
    expect(compareArms(base, far)).toMatchObject({ delta: -20, change: -0.2, beyondNoise: true })
  })
})

describe('topOfProfile', () => {
  it('reads self time at the leaf and total time once per stack', () => {
    const frame = (functionName: string, lineNumber = 0) => ({ functionName, url: 'file:///r/x.js', lineNumber })
    const profile: CpuProfile = {
      nodes: [
        { id: 1, callFrame: frame('(root)'), children: [2] },
        { id: 2, callFrame: frame('outer', 1), children: [3, 4] },
        { id: 3, callFrame: frame('inner', 5) },
        { id: 4, callFrame: frame('outer', 1) },
      ],
      samples: [3, 3, 2, 4],
      // (a sample's time is the delta to the next one: the last sample's is not known)
      timeDeltas: [0, 1000, 1000, 2000],
    }
    const top = topOfProfile(profile, 5, '/r')
    expect(top.all).toBe(4)
    const by = Object.fromEntries(top.rows.map((r) => [r.key, r]))
    expect(by['inner x.js:6']).toMatchObject({ self: 2, total: 2 })
    // (outer: itself 2 ms (one sample of node 2, the recursive node 4's none), in the stack of every sample once)
    expect(by['outer x.js:2']).toMatchObject({ self: 2, total: 4 })
  })
})

describe('mergeProfiles', () => {
  it('reads the profiles of the rounds as one, the time between them none of theirs', () => {
    const frame = (functionName: string) => ({ functionName, url: 'file:///r/x.js', lineNumber: 0 })
    const one = (name: string): CpuProfile => ({
      nodes: [
        { id: 1, callFrame: frame('(root)'), children: [2] },
        { id: 2, callFrame: frame(name) },
      ],
      samples: [2, 2, 1],
      timeDeltas: [500, 1000, 1000],
    })
    // (the second profile's first delta, 9 s: a collection between the two rounds, outside both)
    const b = { ...one('lay'), timeDeltas: [9_000_000, 1000, 1000] }
    const merged = mergeProfiles([one('lay'), b])
    // (one root, the first's, every round's tree under it: DevTools reads a profile's tree from nodes[0])
    expect(merged.nodes.map((x) => x.id)).toEqual([1, 2, 4])
    expect(merged.nodes[0]?.children).toEqual([2, 4])
    expect(merged.samples).toEqual([2, 2, 1, 4, 4, 1])
    const reach = new Set<number>()
    const walk = (id: number) => {
      reach.add(id)
      for (const c of merged.nodes.find((x) => x.id === id)?.children ?? []) walk(c)
    }
    walk(1)
    expect(merged.samples.every((id) => reach.has(id))).toBe(true)
    const top = topOfProfile(merged, 5, '/r')
    expect(top.all).toBe(4)
    expect(top.rows.find((r) => r.key === 'lay x.js:1')).toMatchObject({ self: 4, total: 4 })
  })
})

describe('pairedChange', () => {
  it('reads each ABBA half as one pair, whichever arm ran first in it', () => {
    const order = ['A', 'B', 'B', 'A']
    // (the machine twice as slow in the second half: each pair's change is still -10 %)
    const p = pairedChange(order, [100, 90, 180, 200], 'A', 'B')
    expect(p.pairs).toBe(2)
    expect(p.median).toBeCloseTo(-0.1)
    expect(p.min).toBeCloseTo(-0.1)
    expect(p.max).toBeCloseTo(-0.1)
  })
})

describe('sharesOfProfile', () => {
  it('counts a sample to each named function on its stack, once however deep', () => {
    const frame = (functionName: string) => ({ functionName, url: 'file:///r/x.js', lineNumber: 0 })
    const profile: CpuProfile = {
      nodes: [
        { id: 1, callFrame: frame('layPage'), children: [2, 4] },
        { id: 2, callFrame: frame('fillPage'), children: [3] },
        { id: 3, callFrame: frame('fillPage') },
        { id: 4, callFrame: frame('other') },
      ],
      samples: [3, 2, 4, 1],
      timeDeltas: [0, 1000, 1000, 1000],
    }
    const s = sharesOfProfile(profile, ['layPage', 'fillPage'])
    expect(s.get('layPage')).toBe(3)
    expect(s.get('fillPage')).toBe(2)
  })
  it('counts a function under another only where it runs inside it', () => {
    const frame = (functionName: string) => ({ functionName, url: 'file:///r/x.js', lineNumber: 0 })
    const profile: CpuProfile = {
      nodes: [
        { id: 1, callFrame: frame('round'), children: [2, 4] },
        { id: 2, callFrame: frame('layPage'), children: [3] },
        { id: 3, callFrame: frame('rank') },
        { id: 4, callFrame: frame('rank') },
      ],
      samples: [3, 4, 4, 2],
      timeDeltas: [0, 1000, 1000, 1000],
    }
    const s = sharesOfProfile(profile, ['layPage', 'rank', 'round'], 'layPage')
    // (rank inside layPage once; beside it twice; round, layPage's caller, never inside it)
    expect([s.get('layPage'), s.get('rank'), s.get('round')]).toEqual([1, 1, 0])
  })
})
