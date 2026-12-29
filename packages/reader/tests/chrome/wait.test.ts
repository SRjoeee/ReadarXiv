// What the reader is told of the wait, as the capsule says it in a host's words (parts.tsx StateWords `wait`): which, by what the pages
// in view have to read and whether their final ones come, one number for the whole of the work in each language, when each is told, and
// the screen that starts a visit
import { R, S } from '@readarxiv/ui'
import { act, createElement, useLayoutEffect } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { App } from '../../src/chrome/App.tsx'
import { eventsOf, waitOf } from '../../src/chrome/events.ts'
import { createController, INITIAL, type ReaderState, reduce } from '../../src/chrome/model.ts'
import { mountChrome } from '../../src/chrome/mount.tsx'
import type { Parts, Wait } from '../../src/chrome/parts.tsx'
import { moved, START, type Work } from '../../src/chrome/progress.ts'
import { displayShown, heldOf } from '../../src/chrome/status.ts'
import { measured, waiting } from '../../src/chrome/Wait.tsx'
import type { PageHas, ReaderState as Session } from '../../src/reader.ts'
import { stubPopovers } from '../popover-stub.ts'
import { mountElement } from '../render-hook.ts'
import { fakeController, PREFS } from './fake-controller.ts'
import { TEST_PARTS } from './parts.ts'

/** the reader's state at one moment, by what a case has of it: what the pages in view have to read, whether their final ones come
 *  (`now` where a case says nothing), and the work: a prepare's `stage`, or the rows of a layer ready, `got` of `total` */
interface Now {
  to?: string
  pages?: PageHas[]
  comes?: Session['comes']
  display?: Session['view']['display']
  stage?: string | null
  got?: number
  total?: number
  lost?: number
  rows?: 'none' | 'arriving' | 'complete' | 'failed'
  waits?: boolean
  laid?: number
  layer?: Session['layer']
  original?: Session['original']
  network?: boolean
}
const at = (o: Now): Session => {
  const { to = 'de', got = 0, total = 20, lost = 0, rows = 'arriving' } = o
  const count = { got, total, lost }
  return {
    paper: { id: '2600.00001', version: 1, title: '', html: null, pdf: '' },
    prefs: { ...PREFS, target: 'de' },
    settings: { s: 'landed', refused: 0 },
    original: o.original ?? { s: 'open', pages: 9, ours: true },
    layer:
      o.layer ??
      ('stage' in o
        ? { s: 'preparing', stage: o.stage ?? null }
        : { s: 'ready', laid: o.laid ?? 0, total: 9, asOriginal: 0 }),
    rows: {
      target: to,
      from: 'server',
      ...(rows === 'none' || ('stage' in o && !o.rows)
        ? { s: 'none' }
        : rows === 'arriving'
          ? { s: rows, ...count, waits: o.waits ?? true }
          : rows === 'complete'
            ? { s: rows, ...count, stopped: null }
            : { s: rows, ...count, why: { kind: 'server' } }),
    },
    view: {
      display: o.display ?? 'bilingual',
      sync: { on: true, available: true },
      scale: 1,
      zoom: 'page-width',
      narrow: false,
      sides: { left: { page: 1, pages: 9 }, right: { page: 1, pages: 9 } },
      outline: [],
      pages: o.pages ?? ['none'],
    },
    comes: o.comes === undefined ? (o.network ? 'offline' : 'now') : o.comes,
    reconnecting: false,
    network: !!o.network,
    faces: null,
    crashed: false,
  }
}

/** a visit, each state of the reader's told event by event, as a host's page tells it, and looked at after each and every tenth of a
 *  second: what is so of the wait */
function visit(o: Partial<ReaderState> = {}) {
  let s: ReaderState = {
    ...INITIAL,
    prefs: { ...PREFS, target: 'de' },
    display: 'bilingual',
    wait: { stage: 'first', target: 'de', work: null },
    ...o,
  }
  let before: Session | null = null,
    now = 0
  const tell = measured()
  const said: { to: string; w: Wait | null }[] = []
  const look = () => void said.push({ to: s.wait && 'target' in s.wait ? s.wait.target : '', w: tell(s, now * 1000) })
  look()
  const last = () => said.at(-1)?.w ?? null
  return {
    said,
    state: () => s,
    number: () => {
      const w = last()
      return w && 'progress' in w ? w.progress : null
    },
    /** the reader's state now, and `seconds` of nothing more told: the stage said at the end, or the cause of none */
    is(x: Now, seconds = 0) {
      const next = at(x)
      const events = eventsOf(before, next)
      before = next
      for (const e of events) {
        s = reduce(s, e)
        look()
      }
      for (let i = 0; i < seconds * 10; i++) {
        now += 0.1
        look()
      }
      const w = last()
      return w && w.stage
    },
  }
}
/** a first making, as the pages in view show it */
const MAKING: Now[] = [
  { stage: null },
  { stage: 'compiling' },
  { stage: 'compiling', pages: ['quick'] },
  { stage: 'laying-out', pages: ['quick'] },
  { pages: ['quick'], got: 0 },
  { pages: ['quick'], got: 12 },
  { pages: ['quick'], got: 20, rows: 'complete', laid: 1 },
  { pages: ['final'], got: 20, rows: 'complete', laid: 1 },
]

describe('the stage, by what the pages in view have to read now', () => {
  it('a paper made for the first time: the first until a page has something of the translation, the rest until each has its final page', () => {
    const v = visit()
    expect(v.is({ original: { s: 'opening', loaded: 0, total: 0 }, layer: { s: 'none' }, rows: 'none' })).toBe('first')
    expect(MAKING.map((x) => v.is(x, 1))).toEqual(['first', 'first', 'rest', 'rest', 'rest', 'rest', 'rest', null])
  })

  it('every row in and the glance still on screen: the rest, until the final page has taken its place', () => {
    const v = visit()
    v.is({ pages: ['quick'], got: 12 }, 2)
    expect(v.is({ pages: ['quick'], got: 20, rows: 'complete', laid: 1 }, 1)).toBe('rest')
    expect(v.is({ pages: ['final'], got: 20, rows: 'complete', laid: 1 })).toBeNull()
  })

  it('a page laid out of view is no page to read, and a page scrolled to with nothing of it is the first again', () => {
    const v = visit()
    expect(v.is({ got: 5, laid: 1 }, 1)).toBe('first')
    expect(v.is({ got: 5, laid: 2, pages: ['quick'] })).toBe('rest')
    expect(v.is({ got: 5, laid: 2, pages: ['none'] })).toBe('first')
  })

  it('a run that has ended has no passage left to come, some of them failed or not', () => {
    const v = visit()
    v.is({ got: 18, lost: 2, rows: 'complete', laid: 1, pages: ['quick'] })
    expect(v.state().wait).toMatchObject({ stage: 'rest', work: { got: 20, total: 20 } })
  })

  it('another language: the first, over the pages of the one before it, until a page of its own is there', () => {
    const v = visit()
    v.is({ pages: ['final'], got: 20, rows: 'complete', laid: 1 })
    expect(v.is({ to: 'fr', waits: false, laid: 1 }, 1)).toBe('first')
    expect(v.is({ to: 'fr', got: 4, laid: 1 }, 1)).toBe('first')
    expect(v.is({ to: 'fr', got: 4, laid: 1, pages: ['quick'] })).toBe('rest')
    expect(v.is({ to: 'fr', got: 20, rows: 'complete', laid: 2, pages: ['final'] })).toBeNull()
  })

  it('a paper with nothing to translate is waited for no more once its pages are as they stay, whatever its count', () => {
    const v = visit()
    expect(v.is({ rows: 'complete', total: 0, pages: ['final'] }, 60)).toBeNull()
  })

  it('the original alone: the first until a page of it is drawn, then the rest while a translation is made, and nothing after it', () => {
    const v = visit({ display: 'original' })
    const original: Now = { display: 'original', pages: ['kept'] }
    expect(v.is({ ...original, pages: ['none'], stage: 'compiling' }, 1)).toBe('first')
    expect(v.is({ ...original, stage: 'compiling' })).toBe('rest')
    expect(v.is({ ...original, got: 3 })).toBe('rest')
    expect(v.is({ ...original, got: 20, rows: 'complete' })).toBeNull()
    const none = visit({ display: 'original' })
    expect(none.is({ ...original, layer: { s: 'none' }, rows: 'none' })).toBeNull()
    // (its rows restated: nothing lacks)
    expect(none.is({ ...original, got: 20, waits: false })).toBeNull()
  })
})

describe('what is told, by the pages in view and whether their final ones come (events.ts waitOf)', () => {
  const none = { layer: { s: 'none' }, rows: 'none' } as const
  const [made, source] = [{ stage: 'compiling' }, { stage: 'fetching' }]
  const rows: Now = { got: 4 }
  const LATER = 1_900_000_000_000
  /** each case: the pages in view, whether the final ones come, the work, and what is told */
  const table: [string, PageHas[], Session['comes'], Now, string | null][] = [
    ['as they stay, more to come elsewhere', ['final', 'kept'], 'now', rows, null],
    ['the references, a page of nothing to translate, the paper still made', ['kept'], 'now', made, null],
    ['read, the final page made', ['quick'], 'now', made, 'rest'],
    ['some read, the final pages made', ['quick', 'none'], 'now', made, 'rest'],
    ['one final, one to come', ['final', 'none'], 'now', rows, 'rest'],
    ['read, the source not had yet: no number', ['quick'], 'now', source, 'first'],
    ['some read, the source not had yet', ['quick', 'soon'], 'now', source, 'first'],
    ['nothing to read, the final pages made', ['none'], 'now', made, 'first'],
    ['read, no final page to come', ['quick', 'kept'], null, none, null],
    ['read, the limit’s time to come', ['quick'], LATER, none, null],
    ['read, the reader’s retry to come', ['quick'], 'retry', none, null],
    ['read, the network lost', ['quick'], 'offline', none, null],
    ['one not, the network lost', ['quick', 'none'], 'offline', none, 'offline'],
    ['one that comes, no final page to', ['quick', 'soon'], null, none, 'first'],
    ['before the panes have any', [], 'now', none, 'first'],
    ['a scan', ['scan'], null, none, 'scan'],
    ['a scan, its paper asked for still', ['scan'], 'now', source, 'first'],
    ['a scan, at the limit', ['scan'], LATER, none, 'scan'],
    ['asked for again at a time, no final page to come', [LATER, 'quick'], null, none, `until ${LATER}`],
    ['the first of two times', [LATER + 9, 'none'], LATER, none, `until ${LATER}`],
    ['the same, the page’s own', [LATER, 'none'], LATER + 9, none, `until ${LATER}`],
    ['nothing of it, the limit’s time to come', ['none'], LATER, none, `until ${LATER}`],
    ['nothing of it, the reader’s retry to come', ['none'], 'retry', none, 'lost translation'],
    ['nothing of it, and none to come', ['quick', 'none'], null, none, null],
  ]
  const said = (x: Now) => {
    const w = waitOf(at(x))
    return w && Object.values('target' in w ? { s: w.stage } : w).join(' ')
  }

  it.each(table)('%s', (_, pages, comes, work, tells) => {
    expect(said({ ...work, pages, comes })).toBe(tells)
  })

  it('the original lost, whatever else is so, asked for again meanwhile or not; one that failed and is not lost yet, the first; the network lost, that', () => {
    for (const pages of [[], ['none']] as PageHas[][]) {
      const failed = { pages, original: { s: 'failed', why: 'network', self: true } } as Now
      const lost = { ...failed, original: { ...failed.original, lost: true } } as Now
      const again = { pages, original: { s: 'opening', loaded: 0, total: 0, lost: true } } as Now
      expect([said(lost), said(again), said({ ...lost, comes: null })]).toEqual(Array(3).fill('lost original'))
      expect(said(failed)).toBe('first')
      expect([said({ ...lost, comes: 'offline' }), said({ ...failed, comes: 'offline' })]).toEqual([
        'offline',
        'offline',
      ])
    }
  })

  it('a word of the host’s own that its code could not be had is the translation lost, its number not counted to its end', () => {
    const v = visit()
    v.is({ stage: 'compiling', pages: ['quick'] })
    const crash = reduce(v.state(), { type: 'fail', event: 'crashed', text: '' })
    expect(crash).toMatchObject({ wait: { stage: 'lost', what: 'translation' }, whole: false })
  })

  it('an address with no paper waits for nothing', () => {
    const paper = { open: async () => ({}) as never, defaults: PREFS }
    expect(createController({ ...paper, paper: '' }).getState().wait).toBeNull()
    expect(createController({ ...paper, paper: '2600.00001' }).getState().wait?.stage).toBe('first')
  })

  it('our server busy is a wait, not an end, and its number stands', () => {
    const v = visit()
    v.is({ stage: 'compiling' }, 3)
    const n = v.number()
    const busy = { s: 'refused', why: 'busy', retryAt: null, self: true } as const
    expect(v.is({ layer: busy, rows: 'none' }, 30)).toBe('first')
    expect(v.number()).toBe(n)
  })
})

describe('the number', () => {
  it('is whole, from 1 to 99, and only grows, whatever the work goes back to', () => {
    const v = visit()
    for (const x of [...MAKING.slice(0, 6), { stage: 'compiling', pages: ['quick'] } as Now, ...MAKING.slice(4, 7)])
      v.is(x, 9)
    const ns = v.said.map(({ w }) => (w && 'progress' in w ? w.progress : -1))
    expect(ns.every((n, i) => Number.isInteger(n) && n >= 1 && n <= 99 && n >= (ns[i - 1] ?? 0))).toBe(true)
    expect(ns.at(-1)).toBeGreaterThan(90)
  })

  it('is the language’s own: one left and asked again goes on from where it was, though its page is not back yet', () => {
    const v = visit()
    v.is({ got: 3, total: 12, pages: ['quick'], laid: 1 }, 2.2)
    const n = v.number() as number
    expect(v.is({ to: 'fr', total: 12, waits: false, laid: 1 }, 0.3)).toBe('first')
    expect(v.number()).toBeLessThan(n)
    expect(v.is({ got: 3, total: 12, laid: 1 })).toBe('first')
    expect(v.number()).toBe(n)
    expect(v.is({ got: 3, total: 12, laid: 1, pages: ['quick'] }, 1)).toBe('rest')
    const de = v.said
      .map(({ to, w }) => (to === 'de' && w && 'progress' in w ? w.progress : null))
      .filter((x) => x !== null)
    expect(de).toEqual([...de].sort((a, b) => a - b))
  })

  it('of another language begins at its own start, however near its end the one before it is', () => {
    const v = visit()
    for (const x of MAKING.slice(0, 7)) v.is(x, 9)
    expect(v.number()).toBeGreaterThan(95)
    v.is({ to: 'fr', got: 0, laid: 1 }, 1)
    expect(v.number()).toBeLessThan(40)
  })

  it('goes on in another language while the paper is prepared, which is both’s, there and back', () => {
    const v = visit()
    v.is({ stage: 'compiling' }, 40)
    const n = v.number() as number
    v.is({ to: 'fr', stage: 'compiling' })
    expect(v.number()).toBe(n)
    v.is({ to: 'fr', stage: 'compiling' }, 9)
    const later = v.number() as number
    expect(later).toBeGreaterThan(n)
    v.is({ stage: 'compiling' })
    expect(v.number()).toBe(later)
  })

  it('stands while the network is lost, and has gone on with the work once it is back: our server stopped for none of it', () => {
    const v = visit()
    const pages: PageHas[] = ['quick', 'none']
    v.is({ got: 0, total: 12, pages }, 0.2)
    const n = v.number() as number
    expect(v.is({ got: 0, total: 12, pages, network: true }, 3)).toBe('offline')
    expect(v.is({ got: 0, total: 12, pages })).toBe('rest')
    expect(v.number()).toBeGreaterThan(n)
  })

  it('is where the step stands that is found under way, and a step goes slower the longer it takes, never past what it owes but to 90', () => {
    const after = (w: Work, seconds: number) => {
      let m = moved(START, w, 0)
      for (let t = 0.1; t <= seconds; t += 0.1) m = moved(m, w, 0.1)
      return m.shown
    }
    // (of 34.3 s in all, 7.6 are behind as the compile begins, 20.7 as the units' layout does)
    expect(after({ prepare: 'compiling' }, 0)).toBeCloseTo(22.2, 1)
    expect(after({ prepare: 'laying-out' }, 0)).toBeCloseTo(60.3, 1)
    expect(after({ prepare: 'compiling' }, 10)).toBeLessThan(after({ prepare: 'units' }, 0))
    const late = [30, 60, 120, 600].map((s) => after({ prepare: 'compiling' }, s))
    expect(late).toEqual([...late].sort((a, b) => a - b))
    expect(late.at(-1)).toBe(90)
    // (the rows by their count, of a paper made before: 6.1 s in all, 3.7 of them until the first)
    expect(after({ got: 0, total: 20 }, 0)).toBe(0)
    expect(after({ got: 10, total: 20 }, 0)).toBeCloseTo(75.4, 1)
    expect(after({ got: 10, total: 20 }, 0)).toBeLessThan(after({ got: 20, total: 20 }, 0))
  })

  it('waits for the first row to come after the prepare, not for one made from its first units, which were there as it ended', () => {
    const made = [{ prepare: 'bundle' }, { got: 4, total: 20 }].reduce((m, w) => moved(m, w, 9), START)
    const alone = [{ prepare: 'bundle' }, { got: 0, total: 20 }].reduce((m, w) => moved(m, w, 9), START)
    expect(made.shown).toBe(alone.shown)
    expect(moved(made, { got: 5, total: 20 }, 9).shown).toBeGreaterThan(90)
  })
})

describe('when it is told', () => {
  const DE = { stage: 'first', target: 'de', work: { got: 0, total: 20 } } as const
  const REST = { ...DE, stage: 'rest' } as const
  const FR = { ...DE, target: 'fr' } as const
  /** each wait for its seconds, looked at as it comes and at each moment the look before it named, as the page does: what is told,
   *  each once, with the ms it stood; and the looks there were. Nothing waited for is the pages in view final, but where `whole` says not */
  const told = (waits: readonly (readonly [ReaderState['wait'], number])[], still = false, whole = true) => {
    const tell = waiting(() => still)
    const seen: { w: Wait | null; ms: number }[] = []
    let ms = 0,
      looks = 0
    for (const [wait, seconds] of waits)
      for (const end = ms + Math.round(seconds * 1000); ms < end; ) {
        const [w, next] = tell({ wait, whole: whole && !wait }, ms)
        const stood = Math.min(end - ms, next ?? Infinity)
        looks++
        ms += stood
        const last = seen.at(-1)
        if (last && JSON.stringify(last.w) === JSON.stringify(w)) last.ms += stood
        else seen.push({ w, ms: stood })
      }
    const stages: [string | null, number][] = []
    for (const { w, ms } of seen) {
      const last = stages.at(-1)
      if (last && last[0] === (w?.stage ?? null)) last[1] += ms
      else stages.push([w?.stage ?? null, ms])
    }
    /** the numbers of each saying of the rest, in order */
    const runs: number[][] = []
    for (const [i, { w }] of seen.entries()) {
      if (w?.stage !== 'rest') continue
      if (seen[i - 1]?.w?.stage !== 'rest') runs.push([])
      runs.at(-1)?.push(w.progress)
    }
    return {
      stages,
      runs,
      looks,
      numbers: seen.flatMap(({ w, ms }) => (w && 'progress' in w ? [[w.progress, ms] as const] : [])),
    }
  }
  const grows = (ns: readonly number[]) => expect(ns).toEqual([...ns].sort((a, b) => a - b))

  /** the whole, told for 0.7 s */
  const whole = (last?: readonly [number, number]) => expect(last).toEqual([100, 700])

  it('at the open at once, and the next words once the ones told have stood 0.6 s', () => {
    expect(
      told([
        [DE, 0.2],
        [REST, 2],
      ]).stages,
    ).toEqual([
      ['first', 600],
      ['rest', 1600],
    ])
    expect(
      told([
        [DE, 3],
        [REST, 2],
      ]).stages,
    ).toEqual([
      ['first', 3000],
      ['rest', 2000],
    ])
    // (nor do they only flash where the final pages are there at once)
    expect(
      told([
        [DE, 0.3],
        [null, 1],
      ]).stages,
    ).toEqual([
      ['first', 600],
      [null, 700],
    ])
  })

  it('the final pages in place for 0.25 s, the number counts up to 100 in some 0.4 s, stands for 0.7 s and goes', () => {
    const { stages, numbers, runs } = told([
      [DE, 1],
      [REST, 2],
      [null, 2],
    ])
    expect(stages.map(([s]) => s)).toEqual(['first', 'rest', null])
    whole(numbers.at(-1))
    const up = runs[0] ?? []
    grows(up)
    const steps = up.slice(up.findIndex((n, i) => n - (up[i - 1] ?? n) > 5))
    expect(steps.length).toBeGreaterThan(5)
    expect(steps.length).toBeLessThan(11)
  })

  it('the number never goes back while it is said, however often the pages in view are final and not: it ends once they have stayed so', () => {
    const PART = { ...REST, work: { got: 10, total: 15 } } as const
    // (gone back to a final page for a moment and on again: nothing of an end)
    for (const away of [0.05, 0.115, 0.2]) {
      const { stages, runs } = told([
        [PART, 2],
        [null, away],
        [PART, 2],
      ])
      expect(stages).toEqual([['rest', Math.round(4000 + away * 1000)]])
      grows(runs[0] ?? [])
      expect(runs[0]?.at(-1)).toBeLessThan(100)
    }
    // (for so long that its end had begun: it goes no further, and nothing of it is taken back)
    const half = told([
      [PART, 2],
      [null, 0.35],
      [PART, 2],
    ])
    expect(half.stages).toEqual([['rest', 4350]])
    grows(half.runs[0] ?? [])
    expect(half.runs[0]?.at(-1)).toBeLessThan(100)
    // (the whole told: it stands and goes, and more to come is said after it, by its own number)
    const ended = told([
      [PART, 2],
      [null, 1],
      [PART, 3],
    ])
    expect(ended.stages.map(([s]) => s)).toEqual(['rest', null, 'rest'])
    whole(ended.numbers.find(([n]) => n === 100))
    expect(ended.stages[1]?.[1]).toBe(600)
    expect(ended.runs.map((r) => r.at(-1) === 100)).toEqual([true, false])
    for (const r of ended.runs) grows(r)
  })

  it('the whole goes 0.7 s after it was first told, whatever is so by then: what follows comes by a time of its own, and until it nothing is said', () => {
    const PART = { ...REST, work: { got: 10, total: 15 } } as const
    const count = told([
      [PART, 2],
      [null, 3],
    ])
    // (when it is told: the pages final since 2 s)
    const at = count.numbers.reduce((ms, [n, stood]) => ms + (n < 100 ? stood : 0), 0)
    const flips = [1, 36, 555, 650, 699]
    // (a page scrolled to with nothing of it, and nothing more happens)
    for (const flip of flips) {
      const { stages, numbers } = told([
        [PART, 2],
        [null, (at + flip) / 1000 - 2],
        [DE, 5],
      ])
      whole(numbers.find(([n]) => n === 100))
      const none = Math.max(0, flip + 600 - 700)
      expect(stages).toEqual([['rest', at + 700], ...(none ? [[null, none]] : []), ['first', 5000 + flip - 700 - none]])
    }
    // (another language asked for, nine times in a row: said to load once the first has not come in 0.25 s)
    for (const flip of flips) {
      const { stages, numbers } = told([
        [PART, 2],
        [null, (at + flip) / 1000 - 2],
        ...[...'frfrfrfrf'].map((_, i) => [{ ...FR, target: i % 2 ? 'es' : 'fr' }, 0.185] as const),
        [FR, 2],
      ])
      whole(numbers.find(([n]) => n === 100))
      const none = Math.max(0, flip + 250 - 700)
      expect(stages.slice(0, none ? 2 : 1)).toEqual([['rest', at + 700], ...(none ? [[null, none]] : [])])
      expect(stages.at(-1)?.[0]).toBe('first')
      expect(stages.length).toBe(none ? 3 : 2)
    }
  })

  it('nor is a number, or the network lost, said for longer the more other languages are asked for', () => {
    const PRESSES = Array.from({ length: 9 }, (_, i) => [{ ...FR, target: i % 2 ? 'es' : 'fr' }, 0.185] as const)
    expect(told([[REST, 2], ...PRESSES]).stages).toEqual([
      ['rest', 2250],
      ['first', 1415],
    ])
    expect(told([[REST, 2], [{ stage: 'offline' }, 2], ...PRESSES]).stages).toEqual([
      ['rest', 2000],
      ['offline', 2250],
      ['first', 1415],
    ])
  })

  it('another language that comes in 0.25 s changes no words, and one asked for after it counts from the first', () => {
    const quick = told([
      [REST, 2],
      [FR, 0.2],
      [{ ...FR, stage: 'rest' }, 2],
    ])
    expect(quick.stages).toEqual([['rest', 4200]])
    const thrice = (each: number) =>
      told([
        [REST, 2],
        [FR, each],
        [{ ...FR, target: 'ja' }, each],
        [REST, 2],
      ]).stages
    expect(thrice(0.1)).toEqual([['rest', 4200]])
    expect(thrice(0.2)).toEqual([
      ['rest', 2250],
      ['first', 600],
      ['rest', 1550],
    ])
    // (over pages that were all final, and its own come one after the other)
    expect(
      told([
        [null, 2],
        [FR, 0.2],
        [{ ...FR, stage: 'rest' }, 0.5],
        [null, 2],
      ]).stages,
    ).toEqual([[null, 4700]])
  })

  it('one asked for while a page scrolled to waits has its own 0.25 s: come within it, no word that it loads', () => {
    const PART = { ...REST, work: { got: 10, total: 15 } } as const
    /** a page with nothing of it scrolled to, another language asked for 0.35 s later, there in 0.05 s */
    const pressed = (
      before: readonly (readonly [ReaderState['wait'], number])[],
      then: ReaderState['wait'],
      page = DE as ReaderState['wait'],
    ) => told([...before, [page, 0.35], [FR, 0.05], [then, 3]]).stages.map(([s]) => s)
    const some = { ...PART, target: 'fr' } as const
    // (the words told stay, whether its pages are final or its number goes on)
    expect(pressed([[PART, 2]], null)).toEqual(['rest', null])
    expect(pressed([[PART, 2]], some)).toEqual(['rest'])
    // (over the whole, which goes at its time)
    const whole = [
      [PART, 2],
      [null, 0.83],
    ] as const
    expect(pressed(whole, null)).toEqual(['rest', null])
    expect(pressed(whole, some)).toEqual(['rest', null, 'rest'])
    // (and over nothing told, in a language that came without a word too: it is the one read since, and a page scrolled to in it is told
    // of once it has been so for 0.6 s)
    const ES = { ...FR, target: 'es' }
    const quick = [
      [DE, 1],
      [null, 2],
      [ES, 0.05],
      [null, 2],
    ] as const
    expect(pressed(quick.slice(0, 2), null)).toEqual(['first', null])
    expect(pressed(quick, null, ES)).toEqual(['first', null])
    expect(told([...quick, [ES, 0.5], [null, 2]]).stages).toEqual([
      ['first', 1000],
      [null, 6550],
    ])
  })

  it('one left for the language before it, over a page with nothing in either, is one wait from the first press', () => {
    const PART = { ...REST, work: { got: 10, total: 15 } } as const
    /** a page with nothing of it scrolled to, and 0.1 s later the languages pressed, 0.185 s apart: when it is said to load */
    const said = (before: readonly (readonly [ReaderState['wait'], number])[], presses: string) => {
      const { stages } = told([
        ...before,
        [DE, 0.1],
        ...[...presses].map((l) => [l === 'f' ? FR : DE, 0.185] as const),
        [DE, 2],
      ])
      expect(stages.at(-1)?.[0]).toBe('first')
      return stages.slice(0, -1).reduce((ms, [, stood]) => ms + stood, 0)
    }
    const quiet = [
      [DE, 1],
      [null, 1],
    ] as const
    for (const before of [[[PART, 2]], quiet] as const) {
      for (const presses of ['fd', 'fdfdfdfdf']) expect(said(before, presses)).toBe(2350)
      // (a page scrolled to, and no language pressed)
      expect(said(before, '')).toBe(2600)
    }
  })

  it('one that does not is said to load, and what follows is said as its first page comes, never sooner than 0.6 s after', () => {
    const took = (seconds: number, before: ReaderState['wait'] = REST) =>
      told([
        [before, 2],
        [FR, seconds],
        [{ ...FR, stage: 'rest' }, 2],
      ]).stages
    expect(took(1.5)).toEqual([
      ['rest', 2250],
      ['first', 1250],
      ['rest', 2000],
    ])
    expect(took(0.4)).toEqual([
      ['rest', 2250],
      ['first', 600],
      ['rest', 1550],
    ])
    expect(took(1.5, null)).toEqual([
      [null, 2250],
      ['first', 1250],
      ['rest', 2000],
    ])
    // (so soon after words told or gone too: the press is answered in 0.25 s)
    for (const before of [REST, null])
      expect(
        told([
          [DE, 1],
          [before, 0.1],
          [FR, 2],
        ]).stages,
      ).toEqual([
        ['first', 1000],
        [before?.stage ?? null, 350],
        ['first', 1750],
      ])
  })

  it('one asked for as the whole is told: the whole stands to its end, or until the other is said to load', () => {
    const asked = (seconds: number) =>
      told([
        [REST, 2],
        [null, 1],
        [FR, seconds],
        [{ ...FR, stage: 'rest' }, 2],
      ]).stages.map(([s]) => s)
    expect(asked(0.2)).toEqual(['rest', null, 'rest'])
    expect(asked(1)).toEqual(['rest', 'first', 'rest'])
  })

  it('what stops it at once, and the number once it goes on, no less than it was', () => {
    const { stages, numbers } = told([
      [REST, 2],
      [{ stage: 'offline' }, 0.2],
      [REST, 2],
    ])
    expect(stages).toEqual([
      ['rest', 2000],
      ['offline', 600],
      ['rest', 1600],
    ])
    grows(numbers.map(([n]) => n))
    expect(
      told([
        [DE, 0.1],
        [{ stage: 'lost', what: 'translation' }, 1],
      ]).stages,
    ).toEqual([
      ['first', 100],
      ['lost', 1000],
    ])
  })

  it('a number whose work came to no final page is not counted to its end: it leaves as it is, as any other words do', () => {
    const { stages, numbers } = told(
      [
        [REST, 2],
        [null, 2],
      ],
      false,
      false,
    )
    expect(stages).toEqual([
      ['rest', 2600],
      [null, 1400],
    ])
    expect(Math.max(...numbers.map(([n]) => n))).toBeLessThan(50)
  })

  it('the network’s words leave within 0.6 s of its coming back, whatever is so then, a paper with nothing more to come too', () => {
    for (const after of [null, REST, DE] as const)
      for (const lost of [0.085, 0.165, 5]) {
        const { stages } = told([
          [REST, 2],
          [{ stage: 'offline' }, lost],
          [after, 2],
        ])
        const [, offline, next] = stages
        expect([offline?.[0], next?.[0]]).toEqual(['offline', after?.stage ?? null])
        expect(offline?.[1]).toBe(Math.max(600, lost * 1000))
      }
  })

  it('a page scrolled to with nothing of the translation yet is said to load once it has been so for 0.6 s: one laid sooner changes nothing', () => {
    const scrolled = (seconds: number) =>
      told([
        [DE, 1],
        [null, 2],
        [DE, seconds],
        [null, 2],
      ]).stages.slice(1)
    expect(scrolled(0.5)).toEqual([[null, 4500]])
    expect(scrolled(1)).toEqual([
      [null, 2600],
      ['first', 600],
      [null, 1800],
    ])
  })

  it('every passage translated, a page in view still to be drawn is told as one scrolled to: the words before it stand till it comes, or for 0.6 s', () => {
    const DRAWN = { ...REST, work: { got: 20, total: 20 } } as const
    const opened = (seconds: number, rest: ReaderState['wait'] = DRAWN) =>
      told([
        [DE, 0.8],
        [rest, seconds],
        [null, 3],
      ]).stages
    expect(opened(0.5)).toEqual([
      ['first', 1300],
      [null, 3000],
    ])
    expect(opened(1).map(([s]) => s)).toEqual(['first', 'rest', null])
    expect(opened(1)[0]).toEqual(['first', 1400])
    // (passages still to come: said as its first page does)
    expect(opened(0.5, REST).map(([s]) => s)).toEqual(['first', 'rest', null])
  })

  it('is looked at again only where it may change by itself: never while nothing is waited for, a page loads or the network is lost', () => {
    for (const wait of [null, DE, { stage: 'offline' }] as const) expect(told([[wait, 60]]).looks).toBe(1)
    // (its number, four times a second)
    expect(told([[{ ...REST, work: { got: 10, total: 20 } }, 60]]).looks).toBeLessThan(250)
  })

  it('motion reduced, a number is told and not counted up to', () => {
    const { numbers } = told(
      [
        [REST, 1],
        [{ ...REST, work: { got: 10, total: 20 } }, 1],
        [null, 1],
      ],
      true,
    )
    const up = numbers.map(([n]) => n)
    const jumps = up.slice(1).map((n, i) => n - (up[i] ?? 0))
    expect(jumps.filter((d) => d > 5).length).toBe(2)
    whole(numbers.at(-1))
  })
})

describe('the state the shell starts from', () => {
  const make = (paper: string, display: ReaderState['display']) =>
    createController({
      open: async () => ({}) as never,
      paper,
      first: { prefs: { ...PREFS, display }, unreadable: false },
      defaults: PREFS,
    }).getState().display

  it('the display of the preferences read before the first paint is chosen in the first frame; the original where there is no paper', () => {
    expect([make('2610.00002', 'bilingual'), make('2610.00002', 'original'), make('', 'bilingual')]).toEqual([
      'bilingual',
      'original',
      'original',
    ])
  })

  it('another language counts none of the passages of the one before it, translated or failed, and knows how many there are', () => {
    const v = visit()
    v.is({ got: 11, total: 12, lost: 1, rows: 'complete', laid: 1, pages: ['final'] })
    expect(v.state().failedUnits).toBe(1)
    expect(v.is({ to: 'fr', total: 12, waits: false, laid: 1 }, 4)).toBe('first')
    expect(v.state()).toMatchObject({ translated: { got: 0, total: 12 }, failedUnits: 0 })
    // (and has its own again, though it is as the one before it had it)
    v.is({ got: 11, total: 12, lost: 1, rows: 'complete', laid: 1, pages: ['final'] })
    expect(v.state()).toMatchObject({ translated: { got: 11, total: 12 }, failedUnits: 1 })
  })
})

describe('a narrow window, whose rule is `shown`', () => {
  const rules = { narrow: 'shown', words: { wait: () => '' } } as const
  const narrow = { narrow: true, display: 'bilingual' as const }

  it('starts on the original, which is what is on screen, and moves once a page of a translation made before is before the reader', () => {
    const v = visit(narrow)
    const seen = [displayShown(v.state(), rules)]
    const is = (x: Now) => {
      v.is(x)
      seen.push(displayShown(v.state(), rules))
    }
    is({ rows: 'none' })
    // (its second page laid before its first)
    is({ got: 20, rows: 'complete', laid: 1 })
    is({ got: 20, rows: 'complete', laid: 2, pages: ['final'] })
    // (another language, over the pages of this one)
    is({ to: 'fr', waits: false, laid: 2 })
    expect(seen).toEqual(['original', 'original', 'original', 'translation', 'translation'])
    expect(v.state().chose).toBe(false)
    expect(heldOf({ ...v.state(), made: true }, rules)).toBe(false)
  })

  it('keeps it through a first making and after it, until the reader chooses; the original there to read, it is the second stage', () => {
    const v = visit(narrow)
    // (its translation asked for, and nothing known yet of where it is: the original stands for it)
    expect([v.is({ layer: { s: 'none' }, rows: 'none' }), displayShown(v.state(), rules)]).toEqual([
      'first',
      'original',
    ])
    v.is({ stage: null })
    expect(heldOf(v.state(), rules)).toBe(true)
    // (the session holds it: the original is its display)
    const held: Now = { display: 'original', pages: ['kept'] }
    expect(v.is({ ...held, stage: 'compiling' })).toBe('rest')
    v.is({ ...held, got: 12 })
    expect(v.is({ ...held, got: 20, rows: 'complete' })).toBeNull()
    expect([heldOf(v.state(), rules), displayShown(v.state(), rules)]).toEqual([true, 'original'])
    expect(heldOf({ ...v.state(), chose: true }, rules)).toBe(false)
  })

  it('lets it go once the paper has no final version to come: its quick translation is shown as anywhere', () => {
    const v = visit(narrow)
    v.is({ stage: 'fetching' })
    expect(heldOf(v.state(), rules)).toBe(true)
    v.is({ layer: { s: 'none' }, rows: 'none', display: 'original', pages: ['kept'], comes: null })
    expect(heldOf(v.state(), rules)).toBe(false)
    v.is({ layer: { s: 'none' }, rows: 'none', pages: ['quick'], comes: null })
    expect(displayShown(v.state(), rules)).toBe('translation')
  })

  it('a host that draws no wait has side by side as the translation at once; one with no such rule holds nothing', () => {
    const s: ReaderState = { ...INITIAL, prefs: PREFS, narrow: true, display: 'bilingual', phase: 'ready', made: true }
    expect([displayShown(s, { narrow: 'shown' }), displayShown(s, {})]).toEqual(['translation', 'bilingual'])
    expect([heldOf({ ...s, landed: true }, { narrow: 'shown' }), heldOf(s, {})]).toEqual([false, false])
  })
})

describe('in the bar', () => {
  let restore = () => {}
  afterEach(() => {
    vi.useRealTimers()
    restore()
    document.body.innerHTML = ''
  })
  const bar = async (over: Partial<Parts>, state: Partial<ReaderState>) => {
    restore = stubPopovers()
    const fake = fakeController(state)
    const m = await mountElement(createElement(App, { controller: fake.controller, parts: { ...TEST_PARTS, ...over } }))
    const line = () => m.container.querySelector<HTMLElement>('.progress-line') as HTMLElement
    return { ...fake, ...m, line }
  }

  it('the capsule says it in the host’s words, one from the open to the end, and the line at the bar’s foot is the same number', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'], shouldAdvanceTime: true })
    const wait = (now: Wait) => Object.values(now).join(' ')
    const is = (stage: 'first' | 'rest', target: string, work: Work | null) => ({ wait: { stage, target, work } })
    const m = await bar({ words: { wait } }, { phase: 'loading', begun: false, ...is('first', 'zh', null) })
    const capsule = () => m.container.querySelector<HTMLElement>('.capsule')
    const pass = (ms: number) => act(async () => vi.advanceTimersByTime(ms))
    /** the words drawn, those on their way out left out; what a screen reader is told */
    const drawn = () => {
      const words = capsule()?.querySelector('.words')?.cloneNode(true) as HTMLElement
      for (const gone of words.querySelectorAll('.line[data-state=out], .gh, .d[data-out]')) gone.remove()
      return words.textContent
    }
    const spoken = () => capsule()?.querySelector('.sr-only')?.textContent
    const one = capsule()
    expect([drawn(), spoken(), m.line().hasAttribute('data-on')]).toEqual(['first 1', 'first', false])
    expect(m.container.querySelectorAll('.progress-line').length).toBe(1)
    await pass(700)
    await act(async () => m.set(is('rest', 'zh', { prepare: 'laying-out' })))
    await pass(100)
    expect(m.line().hasAttribute('data-on')).toBe(true)
    expect([drawn(), spoken()]).toEqual([`rest ${Number(m.line().style.getPropertyValue('--p')) * 100}`, 'rest'])
    const first = m.line()
    // (its end: the whole, then the line and the capsule leave as they are)
    await act(async () => m.set({ wait: null, whole: true }))
    await pass(600)
    expect([drawn(), spoken(), m.line().style.getPropertyValue('--p')]).toEqual(['rest 100', 'rest', '1'])
    await pass(700)
    expect([capsule()?.hasAttribute('data-out'), m.line().hasAttribute('data-on')]).toEqual([true, false])
    expect([m.line(), capsule()]).toEqual([first, one])
    await pass(200)
    expect(capsule()).toBeNull()
    // (the next wait's is another capsule, and what stops it is said in that one, with no line)
    await act(async () => m.set(is('rest', 'zh', { prepare: 'laying-out' })))
    await pass(700)
    const next = capsule()
    expect([next === one, m.line().hasAttribute('data-on')]).toEqual([false, true])
    await act(async () => m.set({ wait: { stage: 'offline' } }))
    expect([drawn(), spoken(), m.line().hasAttribute('data-on')]).toEqual(['offline', 'offline', false])
    expect(capsule()).toBe(next)
    await m.unmount()
  })

  it('what goes no further: the host’s words, its sign and at most one thing to press, in the one capsule, no card and a switch that works', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'], shouldAdvanceTime: true })
    const words = {
      wait: (now: Wait) => now.stage,
      until: (t: number) => `until ${t}`,
      scan: 'a scan',
      lost: 'not loaded',
      originalLost: 'no original',
      openOriginal: 'on arXiv',
    }
    const retry = vi.fn()
    const m = await bar(
      { words, signs: 'by-state' },
      { phase: 'failed', failure: 'network', paper: { id: '2600.00001v2', title: '' }, wait: { stage: 'offline' } },
    )
    m.controller.retry = retry
    const capsule = () => m.container.querySelector<HTMLElement>('.capsule') as HTMLElement
    const one = capsule()
    const seen = async (wait: ReaderState['wait']) => {
      await act(async () => m.set({ wait }))
      await act(async () => vi.advanceTimersByTime(1000))
      const press = capsule().querySelector<HTMLElement>('.after:not([data-state=out]) [data-action]')
      const sign = capsule().querySelector('.sign:not([data-state=out]) svg')
      return {
        said: capsule().querySelector('.sr-only')?.textContent,
        sign: [...(sign?.children ?? [])].map((x) => x.getAttribute('d') ?? x.tagName).join(' '),
        press: press?.textContent ?? null,
        tone: capsule().dataset.tone ?? null,
        node: press,
      }
    }
    const offline = await seen({ stage: 'offline' })
    const until = await seen({ stage: 'until', at: 9 })
    const scan = await seen({ stage: 'scan' })
    const lost = await seen({ stage: 'lost', what: 'translation' })
    lost.node?.click()
    expect(retry).toHaveBeenCalledTimes(1)
    const original = await seen({ stage: 'lost', what: 'original' })
    const all = [offline, until, scan, lost, original]
    expect(all.map((x) => [x.said, x.press])).toEqual([
      ['offline', null],
      ['until 9', null],
      ['a scan', null],
      ['not loaded', S.failed.retry],
      ['no original', 'on arXiv'],
    ])
    // (a sign of its own each, the two lost one; none in the danger's red)
    expect(new Set(all.map((x) => x.sign)).size).toBe(4)
    expect([lost.sign === original.sign, all.every((x) => x.sign && !x.tone)]).toEqual([true, true])
    expect(original.node?.getAttribute('href')).toBe('https://arxiv.org/pdf/2600.00001v2')
    expect(capsule()).toBe(one)
    expect(m.container.querySelector('.card')).toBeNull()
    expect(m.container.querySelectorAll('.seg.display [role=radio][aria-disabled=true]').length).toBe(0)
    await m.unmount()
  })

  it('a host with no words of its own for one has the catalogue’s, or those it gives for the like', async () => {
    const said = async (words: Parts['words'], wait: ReaderState['wait']) => {
      const m = await bar({ words: { wait: () => '', ...words } }, { wait })
      const text = m.container.querySelector('.capsule .sr-only')?.textContent
      await m.unmount()
      return text
    }
    const [until, lost] = [
      { stage: 'until', at: 9 },
      { stage: 'lost', what: 'translation' },
    ] as const
    const notNow = (t: number | null) => `not now ${t}`
    expect([await said({}, until), await said({ notNow }, until)]).toEqual([R.status.notNow, 'not now 9'])
    expect([await said({}, lost), await said({ notNow }, lost)]).toEqual([R.status.notNow, 'not now null'])
    expect([await said({}, { stage: 'scan' }), await said({ noPdf: 'none' }, { stage: 'scan' })]).toEqual([
      R.status.noPdf,
      'none',
    ])
    expect(await said({}, { stage: 'lost', what: 'original' })).toBe(R.status.notNow)
  })

  it('our server at capacity is a wait, and never said as the limit: neither once the limit’s hour has come nor for another language asked for', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'], shouldAdvanceTime: true })
    const words = { wait: (now: Wait) => now.stage, until: (at: number) => `limit ${at}` }
    /** each state of the reader's for its ms: what the capsule says, one after another */
    const said = async (steps: readonly (readonly [Now, number])[]) => {
      const v = visit()
      const m = await bar({ words }, v.state())
      const seen: (string | null)[] = []
      for (const [x, ms] of steps) {
        v.is(x)
        await act(async () => m.set(v.state()))
        for (let t = 0; t < ms; t += 50) {
          const is = m.container.querySelector('.capsule:not([data-out]) .sr-only')?.textContent ?? null
          if (is !== seen.at(-1)) seen.push(is)
          await act(async () => vi.advanceTimersByTime(50))
        }
      }
      await m.unmount()
      return seen
    }
    const refused = (why: 'limit' | 'busy', retryAt: number) => ({ why, retryAt, self: true }) as const
    // (the limit until its hour, asked again at it, and the answer: at capacity)
    expect(
      await said([
        [{ layer: { s: 'none' }, rows: 'none' }, 300],
        [{ layer: { s: 'refused', ...refused('limit', 1650) }, rows: 'none', comes: 1650 }, 1300],
        [{ layer: { s: 'none' }, rows: 'none' }, 150],
        [{ layer: { s: 'refused', ...refused('busy', 31_800) }, rows: 'none' }, 2000],
      ]),
    ).toEqual(['first', 'limit 1650', 'first'])
    // (a paper read in one language, another asked for, and the answer a moment after: at capacity)
    const paper = { s: 'ready', laid: 2, total: 9, asOriginal: 0 } as const
    expect(
      await said([
        [{ got: 20, rows: 'complete', laid: 2, pages: ['final'] }, 1500],
        [{ to: 'fr', rows: 'none', layer: paper }, 100],
        [{ to: 'fr', rows: 'none', layer: { ...paper, stopped: refused('busy', 31_600) } }, 2000],
      ]),
    ).toEqual(['first', null, 'first'])
  })

  it('stands on the original from the first frame of a narrow window, whose session is told of it as it opens', async () => {
    restore = stubPopovers()
    const width = vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(390)
    const setNarrow = vi.fn()
    const controller = createController({
      open: async () => ({ setNarrow }) as never,
      paper: '2600.00001v1',
      defaults: PREFS,
      first: { prefs: { ...PREFS, display: 'bilingual' }, unreadable: false },
    })
    const root = document.body.appendChild(document.createElement('div'))
    const drawn: (string | null)[][] = []
    /** each drawing of the switch, read before the browser has painted it */
    const Look = () => {
      useLayoutEffect(() => {
        drawn.push([...root.querySelectorAll('.seg.display [role="radio"]')].map((x) => x.getAttribute('aria-checked')))
      })
      return null
    }
    let leave = () => {}
    await act(async () => {
      const slots = { lead: createElement(Look) }
      leave = mountChrome(root, {
        controller,
        parts: { ...TEST_PARTS, narrow: 'shown', slots, words: { wait: () => '' } },
      })
    })
    expect(drawn.length).toBeGreaterThan(0)
    expect(new Set(drawn.map(String))).toEqual(new Set(['true,false,false']))
    expect(setNarrow.mock.calls).toEqual([[true]])
    await act(async () => leave())
    width.mockRestore()
  })

  it('is read anew while it lasts, with nothing told, and no clock is left once it is over, nor after the bar', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] })
    restore = stubPopovers()
    const under = { stage: 'rest', target: 'zh', work: { prepare: 'compiling' } } as const
    const fake = fakeController({ wait: under })
    const seen: number[] = []
    const { createRoot } = await import('react-dom/client')
    const root = createRoot(document.body.appendChild(document.createElement('div')))
    const { useWait, WaitOf } = await import('../../src/chrome/Wait.tsx')
    const Look = () => {
      const now = useWait()
      if (now && 'progress' in now) seen.push(now.progress)
      return null
    }
    await act(async () =>
      root.render(createElement(WaitOf, { controller: fake.controller } as never, createElement(Look))),
    )
    await act(async () => vi.advanceTimersByTime(3000))
    expect(seen.at(-1)).toBeGreaterThan(seen[0] as number)
    for (const wait of [null, { stage: 'offline' }] as const) {
      await act(async () => fake.set({ wait }))
      await act(async () => vi.advanceTimersByTime(1500))
      expect(vi.getTimerCount()).toBe(0)
    }
    await act(async () => fake.set({ wait: under }))
    expect(vi.getTimerCount()).toBe(1)
    await act(async () => root.unmount())
    expect(vi.getTimerCount()).toBe(0)
  })

  it('none given, the bar is as it was: its own line, its words for assistive technology', async () => {
    const m = await bar({}, { phase: 'preparing', preparing: { progress: 0.68 } })
    expect(m.container.querySelector('.seg.display')?.nextElementSibling).toBeNull()
    expect(m.line().parentElement?.tagName).toBe('HEADER')
    expect(m.container.querySelector('[role=status]')?.textContent).not.toBe('')
    await m.unmount()
  })
})
