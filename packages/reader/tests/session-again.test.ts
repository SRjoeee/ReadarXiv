// What the session does again, and what it says comes (machine.ts): of a host that gives a glance, a paper our server cannot make
// is a paper with no layer, its original held for nothing, asked again when our server names a time; a period's end is asked at
// however often it is answered so, and as the tab is shown again; each attempt of a prepare is followed for ten minutes of its own;
// a document of the revision held that names another time to ask at is heard. And one word for whether the final pages come
// (`comes`), which the chrome reads. The documents are written here.
import type { FailureReason } from '@readarxiv/format'
import { describe, expect, it } from 'vitest'
import { DEFAULTS } from '../src/prefs.ts'
import {
  comes,
  type Doc,
  displayOf,
  holdOf,
  type Input,
  init,
  lostOf,
  PREPARE_DEADLINE_MS,
  PREPARE_WHY,
  type Ref,
  resources,
  type State,
  step,
} from '../src/session/machine.ts'
import { layerOf, paperDoc, prepareOf, runOf } from './helpers/doc.ts'

const T0 = 1_800_000_000_000
const HOUR = 3_600_000
const DAY = 24 * HOUR
const ZH = 'zh-Hans'
const ref = (c: string): Ref => ({ path: `p/2600_00001v1/x/${c.repeat(64)}`, sha256: c.repeat(64), bytes: 10 })
const UNITS = [ref('b')]
const doc = (rev: number, o: Partial<Doc> = {}): Doc =>
  paperDoc({ epoch: 'e', rev, targets: { [ZH]: runOf({ attempt: 0 }) }, ...o })
const running = (rev: number, attempt = 1) =>
  doc(rev, { prepare: prepareOf({ state: 'running', attempt, stage: 'compiling' }) })
const failed = (rev: number, why: FailureReason, retryAt: number | null, attempt = 1) =>
  doc(rev, { prepare: prepareOf({ state: 'failed', attempt, why, retryAt, at: T0 }) })
const made = (rev: number, run = runOf({ state: 'done', units: UNITS })) =>
  doc(rev, {
    prepare: prepareOf({ state: 'done', units: UNITS }),
    layer: layerOf({ catalog: ref('a'), units: UNITS }),
    targets: { [ZH]: run },
  })

/** a visit in zh-Hans, `quick` where its host gives a glance: inputs fed at the time it stands at, the timers told as they come due */
function visit(o: { quick?: boolean; display?: 'original' | 'bilingual'; targets?: string[] } = {}) {
  let s: State = init({
    paper: { id: '2600.00001', version: 1 },
    here: false,
    defaults: { ...DEFAULTS, display: o.display ?? 'bilingual', target: ZH },
    quick: o.quick ?? true,
    ...(o.targets ? { targets: o.targets } : {}),
    now: T0,
    visible: true,
    online: true,
  })
  let now = T0
  const at = (slot: string) => [...resources(s)].find(([, x]) => x.slot === slot)?.[0]
  const live = (slot: string) => {
    const t = at(slot)
    if (!t) throw new Error(`no ${slot} live`)
    return t
  }
  const feed = (x: Input) => {
    s = step(s, x, now).state
  }
  const v = {
    get s() {
      return s
    },
    feed,
    has: (slot: string) => !!at(slot),
    hear: (d: Doc) => feed({ i: 'paper', t: live('link'), doc: d }),
    lost: (why: string, afterMs?: number) => feed({ i: 'follow.lost', t: live('link'), why, afterMs: afterMs ?? null }),
    answer: (
      d: Doc | null,
      refused?: { why: 'quota' | 'busy' | 'rate' | 'other'; afterMs: number | null; at?: number },
    ) => feed({ i: 'open.answered', t: live('open'), doc: d, ...(refused ? { refused } : {}) }),
    shown: (on: boolean) => feed({ i: 'env.visible', on }),
    /** the time moved to `to`, every timer due on the way told at its own */
    to(to: number) {
      for (;;) {
        const due = [...resources(s)]
          .flatMap(([t, x]) => (x.slot === 'timer' && x.at <= to ? [{ t, at: x.at }] : []))
          .sort((a, b) => a.at - b.at)[0]
        if (!due) break
        now = Math.max(now, due.at)
        feed({ i: 'time', t: due.t, now })
      }
      now = to
      feed({ i: 'panes.laid', laid: 0, total: 0 })
    },
  }
  return v
}
/** the reasons a paper has no final version of its own, as our server's record names them */
const OWN: FailureReason[] = ['no-source', 'cannot-typeset', 'no-main', 'corrupt', 'too-large']

describe('a paper our server cannot make, of a host that gives a glance', () => {
  it.each(OWN)('%s: no layer, no refusal, the original held for nothing, our server followed on', (why) => {
    const v = visit()
    v.hear(failed(1, why, null))
    expect([v.s.layer, holdOf(v.s), displayOf(v.s), v.has('link'), comes(v.s)]).toEqual([
      { s: 'none' },
      null,
      'bilingual',
      true,
      null,
    ])
    // (of a host that gives none, as it was: the paper's own refusal, the original held)
    const plain = visit({ quick: false })
    plain.hear(failed(1, why, null))
    expect([plain.s.layer, holdOf(plain.s), plain.has('link')]).toEqual([
      expect.objectContaining({ s: 'refused', why: PREPARE_WHY[why] }),
      'paper',
      false,
    ])
  })
  it('is asked again at the time our server names, and made then is drawn as any other', () => {
    const v = visit()
    v.hear(failed(1, 'no-source', T0 + DAY))
    v.to(T0 + DAY - 1)
    expect(v.has('open')).toBe(false)
    v.to(T0 + DAY)
    expect(v.has('open')).toBe(true)
    v.answer(running(2, 2))
    expect([v.s.layer.s, comes(v.s)]).toEqual(['preparing', 'now'])
    v.hear(made(3))
    expect(v.s.layer.s).toBe('ready')
  })
  it('a paper that is none, and a reader too old for the layer, are refused as they were', () => {
    const none = visit()
    none.lost('not-found')
    expect([none.s.layer, holdOf(none.s), comes(none.s)]).toEqual([
      expect.objectContaining({ s: 'refused', why: 'not-found' }),
      'paper',
      null,
    ])
    const old = visit()
    old.hear(doc(1, { layer: layerOf({ catalog: ref('a'), units: UNITS, format: 99 }) }))
    expect([old.s.layer, holdOf(old.s)]).toEqual([expect.objectContaining({ s: 'refused', why: 'outdated' }), 'paper'])
  })
  it("one still not opened after its open was answered is our server's trouble, asked again by the reader: never asked round and round", () => {
    const v = visit()
    v.lost('not-opened')
    v.answer(null)
    v.lost('not-opened')
    expect([v.s.layer, holdOf(v.s), v.has('link'), v.has('open'), comes(v.s)]).toEqual([
      expect.objectContaining({ s: 'refused', why: 'unreachable' }),
      null,
      false,
      false,
      'retry',
    ])
    v.feed({ i: 'cmd.retry' })
    expect(v.has('link')).toBe(true)
  })
})

describe("a period's end", () => {
  it('is asked at however many times it is answered so: the look is never stopped for good', () => {
    const v = visit()
    for (let n = 1; n <= 12; n++) {
      v.lost('not-opened')
      const end = v.s.now + HOUR
      v.answer(null, { why: 'quota', afterMs: HOUR, at: end })
      expect([v.s.link.s, comes(v.s)], `refusal ${n}`).toEqual(['stopped', end])
      v.to(end)
      expect(v.has('link'), `asked again after ${n}`).toBe(true)
    }
  })
  it('one named as now is backed off as any refusal is, never asked without end', () => {
    const v = visit()
    const waits: number[] = []
    for (let n = 0; n < 7; n++) {
      v.lost('limit', 0)
      const wake = (v.s.link as { wake: number }).wake
      waits.push(wake - v.s.now)
      v.to(wake)
    }
    expect(waits).toEqual([1000, 2000, 4000, 8000, 16_000, 30_000, 30_000])
  })
  it('the tab put aside and shown again looks at our server at once, where another may have had the paper made; refused again, the time stands', () => {
    const v = visit()
    v.hear(failed(1, 'quota', null))
    const w = visit()
    w.lost('limit', HOUR)
    w.shown(false)
    w.to(T0 + 60_000)
    expect(w.has('link')).toBe(false)
    w.shown(true)
    expect(w.has('link')).toBe(true)
    w.lost('limit', HOUR - 60_000)
    expect(comes(w.s)).toBe(T0 + HOUR)
    w.to(T0 + HOUR)
    expect(w.has('link')).toBe(true)
    w.shown(false)
    w.shown(true)
    w.hear(made(2))
    expect(w.s.layer.s).toBe('ready')
  })
  it('so does one our server was out of reach of; one that is waiting in line keeps its place', () => {
    const v = visit()
    v.lost('unreachable')
    expect(comes(v.s)).toBe('retry')
    v.shown(false)
    v.shown(true)
    expect(v.has('link')).toBe(true)
    const line = visit()
    line.lost('busy', 20_000)
    line.shown(false)
    line.shown(true)
    expect(line.has('link')).toBe(false)
    line.to(T0 + 20_000)
    expect(line.has('link')).toBe(true)
  })
  it('a wait our server named for a prepare outlives the tab put aside, whether it ends while the tab is away or after', () => {
    for (const back of [T0 + 1000, T0 + DAY + 1000]) {
      const v = visit()
      v.hear(failed(1, 'no-source', T0 + DAY))
      v.shown(false)
      v.to(back)
      v.shown(true)
      v.to(T0 + DAY + 1000)
      expect(v.has('open'), String(back - T0)).toBe(true)
    }
  })
})

describe('a prepare followed', () => {
  it('is given its ten minutes an attempt: a second one is not given what the first left', () => {
    const v = visit()
    v.hear(running(1, 1))
    v.to(T0 + PREPARE_DEADLINE_MS - 10_000)
    v.hear(failed(2, 'no-source', T0 + DAY))
    v.to(T0 + DAY)
    v.answer(running(3, 2))
    v.to(T0 + DAY + PREPARE_DEADLINE_MS - 1)
    expect(v.s.link.s).toBe('on')
    v.to(T0 + DAY + PREPARE_DEADLINE_MS)
    expect([v.s.link, comes(v.s)]).toEqual([expect.objectContaining({ s: 'stopped', why: 'unreachable' }), 'retry'])
  })
  it('is followed ten minutes from each time its tab is shown, and no more: one given up and come back to is there for what our server makes then', () => {
    const v = visit()
    v.hear(running(1))
    v.to(T0 + 400_000)
    v.shown(false)
    v.to(T0 + 900_000)
    v.shown(true)
    v.hear(running(2))
    let from = T0 + 900_000
    for (let i = 0; i < 3; i++) {
      v.to(from + PREPARE_DEADLINE_MS - 1)
      expect([i, v.s.link.s]).toEqual([i, 'on'])
      v.to(from + PREPARE_DEADLINE_MS)
      // (given up: not asked again however long the tab stays)
      v.to(from + 10 * PREPARE_DEADLINE_MS)
      expect([i, v.s.link.s, comes(v.s)]).toEqual([i, 'stopped', 'retry'])
      v.shown(false)
      from += 11 * PREPARE_DEADLINE_MS
      v.to(from)
      v.shown(true)
      expect([i, v.s.link.s]).toEqual([i, 'on'])
    }
    v.to(from + 1)
    v.hear(made(3))
    expect(v.s.layer.s).toBe('ready')
  })
  it('two attempts heard one after the other with nothing between are two', () => {
    const v = visit()
    v.hear(running(1, 1))
    v.to(T0 + 590_000)
    v.hear(running(2, 2))
    v.to(T0 + 700_000)
    expect(v.s.link.s).toBe('on')
  })
  it('an attempt of the same number under another build of the paper is another', () => {
    const v = visit()
    v.hear(running(1))
    v.to(T0 + 590_000)
    v.hear({ ...running(1), epoch: 'f' })
    v.to(T0 + 700_000)
    expect(v.s.link.s).toBe('on')
  })
})

describe('a document of the revision held', () => {
  it('that names another time to ask at is heard: a refusal due again under a new build is asked at once, though no revision moved', () => {
    const v = visit()
    v.hear(failed(4, 'cannot-typeset', null))
    expect(v.has('open')).toBe(false)
    v.hear(failed(4, 'cannot-typeset', T0))
    expect(v.has('open')).toBe(true)
  })
  it('and asked again at the next time, where the open started nothing: once a time, never twice', () => {
    const v = visit()
    v.hear(failed(4, 'no-source', T0))
    v.answer(failed(4, 'no-source', T0 + HOUR))
    expect(v.has('open')).toBe(false)
    v.to(T0 + HOUR)
    expect(v.has('open')).toBe(true)
    v.answer(failed(4, 'no-source', T0 + HOUR))
    v.hear(failed(4, 'no-source', T0 + HOUR))
    expect(v.has('open')).toBe(false)
  })
})

describe('whether the final pages come (`comes`)', () => {
  const cases: [string, () => State, ReturnType<typeof comes>][] = [
    ['nothing heard yet', () => visit().s, 'now'],
    ['not opened, its open asked', () => heardBy((v) => v.lost('not-opened')), 'now'],
    ['a prepare under way', () => heardBy((v) => v.hear(running(1))), 'now'],
    ['a prepare to be asked for', () => heardBy((v) => v.hear(doc(1))), 'now'],
    ['our server at capacity, its place kept', () => heardBy((v) => v.lost('busy', 30_000)), 'now'],
    ["the visitor's asks of the minute", () => heardBy((v) => v.lost('rate', 60_000)), 'now'],
    ["a period's end, hours off", () => heardBy((v) => v.lost('limit', HOUR)), T0 + HOUR],
    ['one a minute off or less: said by no time', () => heardBy((v) => v.lost('limit', 60_000)), 'now'],
    ['our server out of reach', () => heardBy((v) => v.lost('unreachable')), 'retry'],
    ['the network down', () => heardBy((v) => v.lost('network')), 'offline'],
    ['the browser offline', () => heardBy((v) => v.feed({ i: 'env.online', on: false })), 'offline'],
    [
      "our server's own failure, asked again at its time",
      () => heardBy((v) => v.hear(failed(1, 'internal', T0 + HOUR))),
      T0 + HOUR,
    ],
    ['a prepare it queued', () => heardBy((v) => v.hear(failed(1, 'busy', T0 + HOUR))), 'now'],
    ["the period's end, in the record", () => heardBy((v) => v.hear(failed(1, 'quota', T0 + HOUR))), T0 + HOUR],
    ['the paper has none', () => heardBy((v) => v.hear(failed(1, 'cannot-typeset', null))), null],
    [
      'nor today: what is asked again tomorrow is no promise',
      () => heardBy((v) => v.hear(failed(1, 'no-source', T0 + DAY))),
      null,
    ],
    [
      'made, its rows arriving',
      () => heardBy((v) => v.hear(made(1, runOf({ state: 'running', units: UNITS })))),
      'now',
    ],
    ['a language the reader does not set', () => visit({ targets: ['ja'] }).s, null],
    ['the original chosen: nothing is asked', () => visit({ display: 'original' }).s, null],
  ]
  function heardBy(f: (v: ReturnType<typeof visit>) => void): State {
    const v = visit()
    f(v)
    return v.s
  }
  it.each(cases)('%s', (_name, state, want) => {
    expect(comes(state())).toBe(want)
  })
  it('of rows that failed: asked again by the session, at a time, or by the reader alone', () => {
    const rows = (why: Parameters<typeof rowsFailed>[0]) => comes(rowsFailed(why))
    function rowsFailed(why: Extract<Input, { i: 'rows.failed' }>['why']): State {
      const v = visit()
      v.hear(made(1, runOf({ state: 'running', units: UNITS })))
      const t = [...resources(v.s)].find(([, x]) => x.slot === 'rows')?.[0] ?? ''
      v.feed({ i: 'rows.failed', t, why })
      return v.s
    }
    expect(rows({ kind: 'unavailable', retryAfterMs: HOUR })).toBe(T0 + HOUR)
    expect(rows({ kind: 'unavailable', retryAfterMs: 5000 })).toBe('now')
    expect(rows({ kind: 'unavailable' })).toBe('retry')
  })
})

describe('an original the network fails to bring', () => {
  it('is asked for again a second on, however often, and told as lost from the third failure in a row until something of it comes', () => {
    const v = visit()
    const ticket = () => [...resources(v.s)].find(([, x]) => x.slot === 'original')?.[0] ?? ''
    const said: boolean[] = []
    let at = T0
    for (let i = 0; i < 7; i++) {
      v.feed({ i: 'original.failed', t: ticket(), why: 'network' })
      expect(v.s.original).toMatchObject({ s: 'failed', retryAt: at + 1000 })
      said.push(lostOf(v.s))
      at += 1000
      v.to(at)
      expect(v.s.original.s).toBe('opening')
      said.push(lostOf(v.s))
    }
    expect(said).toEqual([false, false, false, false, ...Array(10).fill(true)])
    v.feed({ i: 'original.progress', t: ticket(), loaded: 65536 })
    expect(lostOf(v.s)).toBe(false)
    v.feed({ i: 'original.opened', t: ticket(), pages: 4, bytes: 1000 })
    v.feed({ i: 'original.failed', t: ticket() || (v.s.original as { t: string }).t, why: 'network' })
    expect([v.s.original, lostOf(v.s)]).toEqual([expect.objectContaining({ tries: 1 }), false])
  })
  it('one that is not there, or is no PDF, is lost at once', () => {
    for (const why of ['not-found', 'unreadable'] as const) {
      const v = visit()
      v.feed({ i: 'original.failed', t: [...resources(v.s)].find(([, x]) => x.slot === 'original')?.[0] ?? '', why })
      expect(lostOf(v.s)).toBe(true)
    }
  })
})
