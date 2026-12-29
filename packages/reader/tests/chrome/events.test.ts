// The reader's state told to the chrome (chrome/events.ts) and folded by the chrome's model (`reduce`): the transitions both
// hosts' pages go through, the website's (our server's rows, an address's target) and the extension's (rows made here, a key),
// each as the chrome shows it.
import { describe, expect, it } from 'vitest'
import {
  LASTING as CHROME_LASTING,
  DEFAULTS,
  eventsOf,
  INITIAL,
  kindOf,
  LAYER_WHY,
  type ReaderState,
  reduce,
} from '../../src/index.ts'
import { LASTING as SESSION_LASTING } from '../../src/session/machine.ts'

const base: ReaderState = {
  paper: { id: '2601.00002', version: 1, title: '', html: null, pdf: 'https://arxiv.org/pdf/2601.00002v1' },
  prefs: { ...DEFAULTS, target: 'zh' },
  settings: { s: 'landed', refused: 0 },
  original: { s: 'opening', loaded: 0, total: 0 },
  layer: { s: 'none' },
  rows: { target: 'de', from: 'server', s: 'none' },
  view: {
    display: 'bilingual',
    sync: { on: true, available: true },
    scale: 1,
    zoom: 'page-width',
    narrow: false,
    sides: { left: { page: 1, pages: 0 }, right: { page: 1, pages: 0 } },
    outline: [],
  },
  reconnecting: false,
  network: false,
  faces: null,
  crashed: false,
}
/** the chrome's state after the reader went through `states`, each told as its events */
const fold = (states: ReaderState[]) => {
  let chrome = INITIAL
  let prev: ReaderState | null = null
  for (const s of states) {
    for (const e of eventsOf(prev, s)) chrome = reduce(chrome, e)
    prev = s
  }
  return chrome
}
const open = {
  ...base,
  original: { s: 'open' as const, pages: 2, ours: true },
  view: { ...base.view, sides: { left: { page: 1, pages: 2 }, right: { page: 1, pages: 2 } } },
}

describe("the reader's state as the chrome's", () => {
  it("a paper being prepared, then laid, its rows arriving, then complete: the chrome's phases in turn", () => {
    const preparing = { ...open, layer: { s: 'preparing' as const, stage: 'compiling' } }
    const ready = {
      ...open,
      layer: { s: 'ready' as const, laid: 0, total: 2, asOriginal: 0 },
      rows: { target: 'de', from: 'server' as const, s: 'arriving' as const, got: 4, total: 15, lost: 0, waits: true },
    }
    const complete = {
      ...ready,
      layer: { s: 'ready' as const, laid: 2, total: 2, asOriginal: 0 },
      rows: {
        target: 'de',
        from: 'server' as const,
        s: 'complete' as const,
        got: 15,
        total: 15,
        lost: 0,
        stopped: null,
      },
    }
    expect(fold([base]).phase).toBe('loading')
    expect(fold([base, open, preparing])).toMatchObject({
      phase: 'preparing',
      preparing: { progress: 0.12 },
    })
    expect(fold([base, open, preparing, ready])).toMatchObject({ phase: 'translating', progress: 4 / 15 })
    const done = fold([base, open, preparing, ready, complete])
    expect(done.phase).toBe('ready')
    expect(done.layer).toMatchObject({ laid: 2, total: 2 })
  })
  it("the prepare's stage, our server's record's own, told as the share of the prepare it stands at, each stage once and in turn (the coordinator's decision 4, 2026-11-11)", () => {
    const at = (stage: string | null) => ({ ...open, layer: { s: 'preparing' as const, stage } })
    const told: (number | null)[] = []
    let prev: ReaderState = open
    for (const s of [null, 'fetching', 'fetching', 'compiling', 'units', 'laying-out', 'bundle', 'bundle']) {
      const next = at(s)
      for (const e of eventsOf(prev, next)) if (e.type === 'preparing') told.push(e.progress)
      prev = next
    }
    expect(told).toEqual([0, 0.02, 0.12, 0.52, 0.68, 0.97])
    // (a stage this reader does not know stands at the prepare's start; no place in a queue is told: the record names none)
    expect(eventsOf(open, at('later')).find((e) => e.type === 'preparing')).toEqual({ type: 'preparing', progress: 0 })
  })
  it('rows read of a run done, or a run that restates rows the view holds, tell no translation under way: their end alone', () => {
    const laid = { ...open, layer: { s: 'ready' as const, laid: 2, total: 2, asOriginal: 0 } }
    const reading = {
      ...laid,
      rows: { target: 'de', from: 'server' as const, s: 'arriving' as const, got: 0, total: 15, lost: 0, waits: false },
    }
    const held = { ...reading, rows: { ...reading.rows, got: 15 } }
    const complete = {
      ...laid,
      rows: {
        target: 'de',
        from: 'server' as const,
        s: 'complete' as const,
        got: 15,
        total: 15,
        lost: 0,
        stopped: null,
      },
    }
    expect(eventsOf(laid, reading)).toEqual([])
    expect(eventsOf(reading, held)).toEqual([])
    expect(eventsOf(held, complete)).toEqual([{ type: 'translated', got: 15, total: 15, lost: 0, stopped: null }])
    for (const s of [reading, held]) expect(fold([base, laid, s]).phase).toBe('ready')
  })
  it("the view's wait over while the rows still come (every unit shown holds its translation) is told as the run's end", () => {
    const laid = { ...open, layer: { s: 'ready' as const, laid: 2, total: 2, asOriginal: 0 } }
    const waits = {
      ...laid,
      rows: { target: 'de', from: 'server' as const, s: 'arriving' as const, got: 10, total: 15, lost: 0, waits: true },
    }
    const held = { ...waits, rows: { ...waits.rows, got: 15, waits: false } }
    expect(eventsOf(waits, held)).toEqual([{ type: 'translated', got: 15, total: 15, lost: 0, stopped: null }])
    expect(fold([base, laid, waits])).toMatchObject({ phase: 'translating', translated: { got: 10, total: 15 } })
    expect(fold([base, laid, waits, held])).toMatchObject({ phase: 'ready', translated: { got: 15, total: 15 } })
  })
  it("the chrome's preferences carry the target shown (the visit's), never the stored one over it", () => {
    expect(fold([base]).prefs?.target).toBe('de')
    expect(fold([base, { ...base, rows: { target: 'fr', from: 'server', s: 'none' } }]).prefs?.target).toBe('fr')
    // (with no visit of its own the stored preferences are told as they are)
    const own = { ...base, rows: { target: 'zh', from: 'server' as const, s: 'none' as const } }
    expect(fold([own]).prefs).toBe(own.prefs)
  })
  it("the paper's id with its version, the title once known; nothing told twice", () => {
    const titled = { ...base, paper: { ...base.paper, title: 'A paper' } }
    expect(fold([base, titled]).paper).toEqual({ id: '2601.00002v1', title: 'A paper' })
    expect(eventsOf(titled, titled)).toEqual([])
  })
  it('a layer refused for good greys the translated displays; one refused for a while says so and keeps them', () => {
    for (const [why, unavailable] of Object.entries(LAYER_WHY)) {
      const s = { ...open, layer: { s: 'refused' as const, why: why as never, retryAt: null } }
      expect(fold([base, open, s]).unavailable?.why, why).toBe(unavailable)
    }
    expect(LAYER_WHY.outdated).toBe('unknown-versions')
    expect(fold([open, { ...open, layer: { s: 'refused', why: 'no-source', retryAt: null } }]).available).toBe(false)
    expect(fold([open, { ...open, layer: { s: 'refused', why: 'busy', retryAt: 5 } }])).toMatchObject({
      available: true,
      unavailable: { why: 'busy', retryAt: 5 },
    })
  })
  it("one table says which refusals last (session/machine.ts LASTING): the chrome holds the paper's exactly where the session does", () => {
    for (const [why, unavailable] of Object.entries(LAYER_WHY)) {
      expect(CHROME_LASTING.has(unavailable), why).toBe(SESSION_LASTING.has(why as never))
      const s = { ...open, layer: { s: 'refused' as const, why: why as never, retryAt: null } }
      // (a passing refusal leaves the translated displays to be had: a retry asks again, machine.ts cmd.retry)
      expect(fold([base, open, s]).available, why).toBe(!SESSION_LASTING.has(why as never))
    }
  })
  it('a refusal told again with a new time: the chrome follows it (one source for the time said, status inventory 4.2.8)', () => {
    const first = { ...open, layer: { s: 'refused' as const, why: 'limit' as const, retryAt: 60_000 } }
    const again = { ...open, layer: { s: 'refused' as const, why: 'limit' as const, retryAt: 3_600_000 } }
    expect(fold([base, open, first, again]).unavailable).toEqual({ why: 'refused', retryAt: 3_600_000 })
    expect(eventsOf(again, again)).toEqual([])
  })
  it("the rows' counts after their end are the view's too, told whenever they change (Codex 4538550054)", () => {
    // (a stored translation read whole before its layer's units are read: its end told at 0 of 0, then the units read)
    const rows = (got: number, total: number) =>
      ({ target: 'zh', from: 'server', s: 'complete', got, total, lost: 0, stopped: null }) as const
    const ended = { ...open, rows: rows(0, 0) }
    const read = { ...open, rows: rows(12, 12) }
    expect(fold([base, open, ended, read]).translated).toEqual({ got: 12, total: 12 })
    expect(eventsOf(read, read)).toEqual([])
  })
  it("the settings: no notice while the first read is out (the host's own first read stands); unreadable told, a readable landing clears it", () => {
    const reading = { ...base, settings: { s: 'reading' as const, refused: 0 } }
    expect(eventsOf(null, reading).filter((e) => e.type === 'notice')).toEqual([])
    const unreadable = { ...base, settings: { s: 'unreadable' as const, refused: 0 } }
    expect(eventsOf(reading, unreadable).filter((e) => e.type === 'notice')).toEqual([
      { type: 'notice', why: 'unreadable' },
    ])
    expect(eventsOf(unreadable, base).filter((e) => e.type === 'notice')).toEqual([{ type: 'notice', why: null }])
  })
  it("rows failing: a key missing is the settings' card; out of reach the network, a rate limit where the translator named a wait; a refusal an invalid response; a key refused the key's; a target the reader does not set its own notice (format kindOfWhy, the extension's own reading)", () => {
    expect(kindOf({ kind: 'server' })).toBe('network')
    expect(kindOf({ kind: 'unavailable' })).toBe('network')
    expect(kindOf({ kind: 'unavailable', retryAfterMs: 5000 })).toBe('rate-limit')
    expect(kindOf({ kind: 'refused' })).toBe('invalid-response')
    expect(kindOf({ kind: 'unconfigured', code: 'key-refused' })).toBe('auth')
    const ready = { ...open, layer: { s: 'ready' as const, laid: 0, total: 2, asOriginal: 0 } }
    const noKey = {
      ...ready,
      rows: {
        target: 'de',
        from: 'here' as const,
        s: 'failed' as const,
        why: { kind: 'unconfigured' as const, code: 'no-key' },
        got: 0,
        total: 10,
        lost: 0,
      },
    }
    expect(fold([base, ready, noKey])).toMatchObject({ phase: 'failed', failure: 'no-key', failureAt: null })
    // (a wait the translator named: when a retry is due, for a host that offers it at its time; a new run clears it)
    const waiting = { ...noKey, rows: { ...noKey.rows, why: { kind: 'unavailable' as const }, retryAt: 9_000 } }
    expect(fold([base, ready, waiting])).toMatchObject({ phase: 'failed', failure: 'network', failureAt: 9_000 })
    const again = {
      ...ready,
      rows: { target: 'de', from: 'here' as const, s: 'arriving' as const, got: 1, total: 10, lost: 0, waits: true },
    }
    expect(fold([base, ready, waiting, again]).failureAt).toBeNull()
    const target = {
      ...ready,
      rows: {
        target: 'ar',
        from: 'here' as const,
        s: 'failed' as const,
        why: { kind: 'target' as const },
        got: 0,
        total: 0,
        lost: 0,
      },
    }
    expect(fold([base, ready, target])).toMatchObject({ languageSupported: false, unavailable: { why: 'target' } })
  })
  it("whether the sides can scroll together, as the reader knows it (L11's second round, gap 9); a session that does not say leaves them able", () => {
    const apart = { ...open, view: { ...open.view, sync: { on: true, available: false } } }
    expect(fold([base, apart])).toMatchObject({ sync: true, syncAvailable: false })
    expect(fold([base, apart, open])).toMatchObject({ sync: true, syncAvailable: true })
    expect(eventsOf(open, apart)).toEqual([{ type: 'sync', on: true, available: false }])
    // (the extension's today session tells the sync with no word of it)
    expect(reduce({ ...INITIAL, syncAvailable: false }, { type: 'sync', on: false }).syncAvailable).toBe(true)
  })
  it('a face lost is told once, as the reader keeps it lost for the visit; none lost, nothing told (UI.md S-R-28)', () => {
    const lost = { ...open, faces: 'lost' as const }
    const faces = (es: readonly { type: string }[]) => es.filter((e) => e.type === 'faces')
    expect(faces(eventsOf(open, lost))).toEqual([{ type: 'faces' }])
    // (a first state already lost tells it too: the host's first tell may come after the loss)
    expect(faces(eventsOf(null, lost))).toEqual([{ type: 'faces' }])
    // (the reader's later states, the face still lost: nothing told again)
    expect(faces(eventsOf(lost, { ...lost, view: { ...lost.view, scale: 2 } }))).toEqual([])
    expect(faces(eventsOf(null, open))).toEqual([])
    expect(faces(eventsOf(base, open))).toEqual([])
  })
})

describe('the way back', () => {
  it('is told as the reader’s state has it, once a change, and folded into the chrome’s', () => {
    const on = { ...base, view: { ...base.view, back: true } }
    expect(eventsOf(base, on)).toContainEqual({ type: 'back', on: true })
    expect(eventsOf(on, { ...on }).filter((e) => e.type === 'back')).toEqual([])
    expect(eventsOf(on, base)).toContainEqual({ type: 'back', on: false })
    expect(INITIAL.back).toBe(false)
    expect(reduce(INITIAL, { type: 'back', on: true }).back).toBe(true)
    expect(reduce(INITIAL, { type: 'back', on: false })).toBe(INITIAL)
  })
})

describe('the language there to read', () => {
  const at = (target: string, reads?: string): ReaderState => ({
    ...open,
    layer: { s: 'ready', laid: 1, total: 2, asOriginal: 0 },
    rows: { target, from: 'server', s: 'complete', got: 15, total: 15, lost: 0, stopped: null },
    view: { ...open.view, ...(reads ? { reads } : {}) },
  })

  it('is told as a page of it is in place, of each language in turn, and never taken back: a page scrolled to is no new wait', () => {
    expect(eventsOf(at('de'), at('de', 'de'))).toEqual([{ type: 'reads', target: 'de' }])
    expect(eventsOf(at('de', 'de'), at('de', 'de'))).toEqual([])
    expect(eventsOf(at('de', 'de'), at('de'))).toEqual([])
    expect(eventsOf(at('de', 'de'), at('fr', 'fr'))).toContainEqual({ type: 'reads', target: 'fr' })
    expect(fold([base, at('de'), at('de', 'de'), at('de')]).reads).toBe('de')
  })

  it('comes with its own count, though it is the same as the one before it', () => {
    expect(fold([base, at('de', 'de'), at('fr')]).translated).toEqual({ got: 15, total: 15 })
  })
})

describe('the visit’s glance', () => {
  it('is told as the reader’s state has it, once a change, and folded into the chrome’s: one fact, a translation to read on the right', () => {
    const on = { ...base, view: { ...base.view, glance: true } }
    expect(eventsOf(base, on)).toContainEqual({ type: 'glance', on: true })
    expect(eventsOf(on, { ...on }).filter((e) => e.type === 'glance')).toEqual([])
    expect(eventsOf(on, base)).toContainEqual({ type: 'glance', on: false })
    // (a first state with none says nothing, the chrome's having none)
    expect(eventsOf(null, base).filter((e) => e.type === 'glance')).toEqual([])
    expect(eventsOf(null, on)).toContainEqual({ type: 'glance', on: true })
    expect(INITIAL.glance).toBeFalsy()
    expect(reduce(INITIAL, { type: 'glance', on: true }).glance).toBe(true)
    expect(reduce(INITIAL, { type: 'glance', on: false })).toBe(INITIAL)
    const stands = reduce(INITIAL, { type: 'glance', on: true })
    expect(reduce(stands, { type: 'glance', on: true })).toBe(stands)
    expect(reduce(stands, { type: 'glance', on: false }).glance).toBe(false)
  })
})
