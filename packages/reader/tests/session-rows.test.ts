// The rows made here, as today's run makes them (R session/run.ts `rank`, `contextOf`, `again`; PDF-READER §8, §11.10): the units
// the page in view waits on first, then ahead before behind; the paper's title and abstract the context; a retry asking for the
// units with no translation alone, every row held kept.
import type { Row, Unit } from '@readarxiv/format'
import { describe, expect, it } from 'vitest'
import {
  ABSTRACT_MAX_CHARS,
  anchorOf,
  bare,
  contextOf,
  keep,
  missingOf,
  ranked,
  heldAsOriginal,
  heldOn,
  rowsTold,
  runOf,
  shownAsOriginal,
  stopOf,
  viewOf,
} from '../src/session/rows.ts'
import { type Doc, init, type Ref, type State, step } from '../src/session/machine.ts'
import { DEFAULTS } from '../src/prefs.ts'
import type { Page } from '../src/compose/page.ts'
import { layerOf, paperDoc, prepareOf, runOf as targetRun } from './helpers/doc.ts'

const u = (n: number, kind = 'para', s = `unit ${n}`): Unit => ({
  id: String(n).padStart(64, '0'),
  kind,
  content: [{ t: 'text', s }],
})
const ok = (x: Unit): Row => ({ id: x.id, ok: true, content: [{ t: 'text', s: 'x' }], by: 'x' })
const lost = (x: Unit): Row => ({ id: x.id, ok: false, why: { kind: 'unavailable' } })
const UNITS = Array.from({ length: 10 }, (_, i) => u(i))
const at = (xs: Unit[]) => xs.map((x) => UNITS.indexOf(x))
/** a page as the composer laid it: its members' states (`off`, the groups a laid one takes off the original), the rows it waits for */
const page = (states: string[], wait: string[] = [], off = 1): Page =>
  ({
    page: 1,
    wait: { rows: wait, faces: [] },
    members: states.map((state, ord) => ({
      ord,
      page: 1,
      state,
      off: state === 'laid' ? off : 0,
      lines: [],
      lit: { left: [], right: [], own: [] },
    })),
    links: [],
  }) as unknown as Page

describe('the rows made here', () => {
  it('asks the units the page in view waits on first, then ahead before behind, behind counted twice as far', () => {
    const near = new Set([UNITS[5]?.id as string, UNITS[6]?.id as string])
    const anchor = anchorOf(UNITS, near, 3, 4)
    expect(anchor).toBe(5)
    expect(at(ranked(UNITS, near, anchor))).toEqual([5, 6, 4, 7, 8, 3, 9, 2, 1, 0])
    // (no page laid yet: the reading place is the page's share of the paper)
    expect(anchorOf(UNITS, new Set(), 3, 4)).toBe(5)
    expect(anchorOf(UNITS, new Set(), 1, 4)).toBe(0)
    expect(at(ranked(UNITS, new Set(), 0))).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9])
  })
  it("asks the paper's own names first, so that the first page laid has its heads' words (PDF-READER §19.14, today's namesFirst)", () => {
    // (the bundle holds them after the source's units: asked by their distance, they came last, and every page laid before
    // their rows kept its theorem heads English in a target whose packages name none, ja)
    const units = [...UNITS.slice(0, 8), u(8, 'name', 'Theorem'), u(9, 'name', 'Definition')]
    const near = new Set([units[2]?.id as string])
    expect(ranked(units, near, 2).map((x) => units.indexOf(x))).toEqual([8, 9, 2, 3, 1, 4, 5, 0, 6, 7])
  })
  it("gives the paper's title and its abstract, cut at a word, as the context", () => {
    const long = `${'word '.repeat(400)}end`
    const units = [u(0, 'heading', 'Title'), u(1, 'abstract', 'First part.'), u(2, 'abstract', long), u(3)]
    const c = contextOf(units, 'Attention Is All You Need')
    expect(c.title).toBe('Attention Is All You Need')
    expect(c.abstract?.startsWith('First part. word word')).toBe(true)
    expect(c.abstract?.endsWith('word...')).toBe(true)
    expect((c.abstract?.length ?? 0) <= ABSTRACT_MAX_CHARS + 3).toBe(true)
    expect(contextOf([u(3)], '')).toEqual({})
  })
  it('a retry asks for the units with no translation alone; a translation held is never replaced by a failure', () => {
    const held = new Map<string, Row>()
    for (const x of UNITS.slice(0, 6)) keep(held, ok(x))
    keep(held, lost(UNITS[6] as Unit))
    expect(at(missingOf(UNITS, held))).toEqual([6, 7, 8, 9])
    const counts = () => viewOf({ units: UNITS, classes: null, held, shown: true, laid: true, run: false })
    expect(counts()).toMatchObject({ got: 6, lost: 1 })
    // (a near call's failure after the first call's translation of one unit: the translation stays)
    expect(keep(held, lost(UNITS[0] as Unit))).toBe(false)
    expect(held.get(UNITS[0]?.id as string)?.ok).toBe(true)
    expect(keep(held, ok(UNITS[6] as Unit))).toBe(true)
    expect(counts()).toMatchObject({ got: 7, lost: 0 })
  })
  it("tells why the units lost got none: the service's most telling word, none where none was lost", () => {
    const held = new Map<string, Row>()
    keep(held, ok(UNITS[0] as Unit))
    expect(stopOf(UNITS, held)).toBeNull()
    keep(held, { id: UNITS[1]?.id as string, ok: false, why: { kind: 'refused' } })
    keep(held, { id: UNITS[2]?.id as string, ok: false, why: { kind: 'aborted' } })
    expect(stopOf(UNITS, held)).toEqual({ kind: 'refused' })
    keep(held, { id: UNITS[3]?.id as string, ok: false, why: { kind: 'unconfigured', code: 'no-key' } })
    keep(held, lost(UNITS[4] as Unit))
    expect(stopOf(UNITS, held)).toEqual({ kind: 'unconfigured', code: 'no-key' })
  })
  it("counts a page near the view as arXiv's by the rule: no part lays a line on it, or it was laid with nothing of its own", () => {
    expect(shownAsOriginal(null, null)).toBe(true)
    expect(shownAsOriginal('d'.repeat(64), page(['none', 'unfit']))).toBe(true)
    expect(shownAsOriginal('d'.repeat(64), page(['laid', 'none']))).toBe(false)
    // (laid, and none of the original's words taken off for it: nothing of its own is seen)
    expect(shownAsOriginal('d'.repeat(64), page(['laid'], [], 0))).toBe(true)
    // (a page still waiting for its rows, or not laid yet, is not settled)
    expect(shownAsOriginal('d'.repeat(64), page(['waiting'], ['x']))).toBe(false)
    expect(shownAsOriginal('d'.repeat(64), null)).toBe(false)
  })
  it('tells a page with no final version, one word for each way it has none: no part, a part that places nothing, one of which nothing could be laid; and not one all of which is to stay the original’s, by the reader’s choice or the paper’s own', () => {
    const part = 'd'.repeat(64)
    expect(bare(null, null)).toBe(true)
    expect(bare(part, page([]))).toBe(true)
    expect(bare(part, page(['none', 'unfit']))).toBe(true)
    expect(bare(part, page(['kept', 'unlocated']))).toBe(true)
    expect(bare(part, page(['left', 'kept', 'left']))).toBe(false)
    // (a page's number kept and no choice of the reader's: what else the page holds, prose of which the part has no member, is not said)
    expect(bare(part, page(['kept']))).toBe(true)
    expect(bare(part, page(['laid', 'unfit']))).toBe(false)
    // (not laid yet, or a row of it still to come; a paper whose head is not read has no word of any)
    expect(bare(part, null)).toBe(false)
    expect(bare(part, page([], ['x']))).toBe(false)
    expect(bare(undefined, null)).toBe(false)
  })
})

describe("the view's rows (viewOf): what the layer shown has of the translation, and whether it waits for more", () => {
  const units: Unit[] = [u(0), u(1), u(2), u(3, 'reference'), { ...u(4), kept: true as const }]
  const held = (xs: Unit[], row = ok) => new Map(xs.map((x) => [x.id, row(x)]))
  const base = { units, classes: null, held: new Map<string, Row>(), shown: true, laid: false, run: true }
  it('counts the units the paper does not keep and the toggles show translated, by the translations held; a failure apart', () => {
    expect(viewOf(base)).toEqual({ waits: true, got: 0, total: 3, lost: 0 })
    const h = held(UNITS.slice(0, 2))
    h.set(UNITS[2]?.id as string, lost(UNITS[2] as Unit))
    expect(viewOf({ ...base, held: h })).toEqual({ waits: true, got: 2, total: 3, lost: 1 })
    // (references on: their units counted where they are shown translated; nothing translated again for them)
    const on = { ...DEFAULTS.classes, references: true }
    expect(viewOf({ ...base, classes: on, held: held(units) })).toEqual({ waits: false, got: 4, total: 4, lost: 0 })
  })
  it('waits only for a run under way, for units of the layer shown with no translation held', () => {
    // (every unit shown held: a run that restates them, or works on units of a layer not shown, waits for nothing)
    expect(viewOf({ ...base, held: held(UNITS.slice(0, 3)) }).waits).toBe(false)
    // (rows read of a run done: no run, no wait, whatever is still to be read)
    expect(viewOf({ ...base, run: false })).toEqual({ waits: false, got: 0, total: 3, lost: 0 })
    // (no layer shown: the prepare is what the view waits for)
    expect(viewOf({ ...base, shown: false }).waits).toBe(false)
    // (the layer's units not read yet: a run waits while nothing is laid, its count none yet)
    expect(viewOf({ ...base, units: null })).toEqual({ waits: true, got: 0, total: 0, lost: 0 })
    expect(viewOf({ ...base, units: null, laid: true }).waits).toBe(false)
  })
})

describe("the run the view waits on (runOf, rowsTold): our server's work for the view, as the document read for the target states it", () => {
  const ref = (c: string): Ref => ({ path: `p/${c}`, sha256: c.repeat(64).slice(0, 64), bytes: 1 })
  const OLD = [ref('a')],
    NEW = [ref('b')]
  const stale = layerOf({ catalog: ref('c'), units: OLD, format: 1, stale: true })
  const fresh = layerOf({ catalog: ref('d'), units: NEW, format: 1 })
  const prepare = (state: Doc['prepare']['state'], attempt = 1): Doc['prepare'] =>
    prepareOf({ state, stage: state === 'running' ? 'compiling' : null, attempt })
  const done = (units: Ref[]) => targetRun({ state: 'done', rows: [ref('r')], done: 70, total: 70, units })
  /** the session with a document heard for its target, its rows `rows` (ended, or still read), and what the test sets over it */
  function heard(
    doc: Pick<Doc, 'prepare' | 'layer' | 'targets'>,
    rows: 'complete' | 'arriving',
    over: Partial<State> = {},
  ): State {
    let s = init({
      paper: { id: '2601.00001', version: 1 },
      here: false,
      defaults: { ...DEFAULTS, display: 'bilingual', target: 'zh-Hans' },
      now: 0,
      visible: true,
      online: true,
    })
    const link = s.link.s === 'on' ? s.link.t : ''
    s = step(s, { i: 'paper', t: link, doc: paperDoc({ epoch: 'e', rev: 1, ...doc }) }).state
    const r = rows === 'complete' ? { s: 'complete' as const, target: 'zh-Hans', stopped: null } : s.rows
    return { ...s, rows: r, ...over }
  }
  const missing = { waits: true, got: 70, total: 100, lost: 0 }
  it("rows ended while our server's prepare runs: a wait while passages of the layer shown are missing, told as arriving; none once all are held (R3)", () => {
    const s = heard({ prepare: prepare('running', 7), layer: stale, targets: { 'zh-Hans': done(NEW) } }, 'complete')
    expect(runOf(s).run).toBe(true)
    expect(rowsTold(s, missing)).toMatchObject({ s: 'arriving', got: 70, total: 100, waits: true })
    expect(rowsTold(s, { waits: false, got: 100, total: 100, lost: 0 })).toMatchObject({ s: 'complete' })
    // (and the rows of a done attempt still being read, the same)
    expect(
      runOf(heard({ prepare: prepare('running', 7), layer: stale, targets: { 'zh-Hans': done(NEW) } }, 'arriving')).run,
    ).toBe(true)
  })
  it('a need the session asks by itself now: the prepare of a stale layer, its open to come or under way; asked and answered with nothing started, no wait', () => {
    const doc = { prepare: prepare('done'), layer: stale, targets: { 'zh-Hans': done(OLD) } }
    const s = heard(doc, 'complete')
    // (the open minted at once for prepare#1)
    expect([s.open.for, runOf(s).run]).toEqual([['prepare#1'], true])
    expect(runOf({ ...s, open: { ...s.open, t: null, for: [] } }).run).toBe(true)
    expect(runOf({ ...s, open: { ...s.open, t: null, for: [], asked: ['prepare#1'] } }).run).toBe(false)
  })
  it("the target done on other units than the layer shown: due, its open asks it (needsOf's comparison of the units by digest)", () => {
    const s = heard({ prepare: prepare('done'), layer: fresh, targets: { 'zh-Hans': done(OLD) } }, 'complete')
    expect(runOf(s).run).toBe(true)
    // (done on the layer's own units: it covers the layer, nothing more comes: a stored translation read)
    expect(
      runOf(heard({ prepare: prepare('done'), layer: fresh, targets: { 'zh-Hans': done(NEW) } }, 'complete')).run,
    ).toBe(false)
  })
  it('the look stopped: asked again by itself for the network (a wait), never past a limit (the reader is to retry)', () => {
    const s = heard({ prepare: prepare('done'), layer: stale, targets: { 'zh-Hans': done(OLD) } }, 'complete')
    const quiet = { ...s.open, t: null, for: [] }
    const stop = (why: 'network' | 'limit') =>
      ({ s: 'stopped', why, retryAt: null, wake: null, timer: null }) as State['link']
    expect(runOf({ ...s, open: quiet, link: stop('network') }).run).toBe(true)
    expect(runOf({ ...s, open: quiet, link: stop('limit') }).run).toBe(false)
  })
  it("our server's work ahead alone and nothing counted yet (the units not read): no wait, and the rows not told ended, so no end and no whole line before the count says the view lacks nothing", () => {
    const s = heard({ prepare: prepare('running', 7), layer: stale, targets: { 'zh-Hans': done(OLD) } }, 'complete')
    const run = runOf(s)
    expect([run.run, run.ahead]).toEqual([true, true])
    const unread = viewOf({
      units: null,
      classes: null,
      held: new Map(),
      shown: true,
      laid: false,
      run: run.run,
      ahead: run.ahead,
    })
    expect(unread).toEqual({ waits: false, got: 0, total: 0, lost: 0 })
    expect(rowsTold(s, unread, run)).toMatchObject({ s: 'arriving', waits: false })
    // (the target's own run to start, the count unknown: the first open's wait, as before)
    const first = heard({ prepare: prepare('running', 7), layer: stale, targets: {} }, 'arriving')
    expect([runOf(first).run, runOf(first).ahead]).toEqual([true, false])
  })
  /** what the rows are told over the layer shown (3 units, 2 held): the probe's reading (integration B11, scratchpad b11/probe) */
  const toldOver = (s: State) => {
    const run = runOf(s)
    const units3 = [u(0), u(1), u(2)]
    const view = viewOf({
      units: units3,
      classes: null,
      held: new Map([units3[0], units3[1]].map((x) => [(x as Unit).id, ok(x as Unit)])),
      shown: true,
      laid: true,
      run: run.run,
      ahead: run.ahead,
    })
    const r = rowsTold(s, view, run)
    return r.s === 'arriving' && r.waits ? 'waits' : r.s
  }
  it('a 429 of capacity the session waits out by itself, ask after ask: one wait, never told done between its re-asks (integration B11 F1)', () => {
    let s = heard(
      {
        prepare: prepare('done'),
        layer: layerOf({ catalog: ref('d'), units: NEW, format: 1 }),
        targets: { 'zh-Hans': done(OLD) },
      },
      'complete',
    )
    const seen = [toldOver(s)]
    let now = 0
    for (let k = 0; k < 4; k++) {
      now += 150
      s = step(
        s,
        { i: 'open.answered', t: s.open.t as string, doc: null, refused: { why: 'busy', afterMs: 1000 } },
        now,
      ).state
      seen.push(toldOver(s))
      const l = s.link as Extract<State['link'], { s: 'stopped' }>
      now = l.wake as number
      s = step(s, { i: 'time', t: l.timer as string, now }).state
      seen.push(toldOver(s))
    }
    expect(seen).toEqual(Array(9).fill('waits'))
  })
  it('our server out of reach while the last document says its prepare runs: the wait is over, the session asking nothing by itself (integration B11 F2)', () => {
    let s = heard({ prepare: prepare('running', 2), layer: stale, targets: { 'zh-Hans': done(NEW) } }, 'complete')
    expect(toldOver(s)).toBe('waits')
    s = step(s, { i: 'follow.lost', t: s.link.s === 'on' ? s.link.t : '', why: 'server' }, 500).state
    expect([s.link.s === 'stopped' && s.link.wake, toldOver(s)]).toEqual([null, 'complete'])
  })
  it("rows made here: the host's run alone, whatever our server does", () => {
    const s = heard({ prepare: prepare('running'), layer: stale, targets: {} }, 'complete', { here: true })
    expect(runOf(s).run).toBe(false)
  })
})

describe("the units held as the original (heldAsOriginal): an accepted row, drawn as arXiv's, by the cause", () => {
  const page = (n: number, states: string[], wait: string[] = []): Page =>
    ({
      page: n,
      wait: { rows: wait, faces: [] },
      members: states.map((state, ord) => ({
        ord,
        page: n,
        state,
        off: 0,
        lines: [],
        lit: { left: [], right: [], own: [] },
      })),
      links: [],
    }) as unknown as Page
  const member = (ord: number) => ({ text: UNITS[ord]?.id }) as never
  const held = new Map<string, Row>(UNITS.slice(0, 6).map((x) => [x.id, ok(x)]))
  held.set(UNITS[6]?.id as string, lost(UNITS[6] as Unit))
  it("counts each unit with a row accepted that a committed page draws as the original, by the prepare's or the lay's cause", () => {
    const states = ['laid', 'unfit', 'unwrapped', 'none', 'left', 'unproven', 'unwrapped']
    expect(heldAsOriginal([page(1, states)], member, held)).toEqual({ unfit: 1, unwrapped: 1, unproven: 1 })
  })
  it('a unit on two pages once; a page still waiting for its rows not at all', () => {
    expect(heldAsOriginal([page(1, ['laid', 'unfit']), page(2, ['laid', 'unfit'])], member, held)).toEqual({ unfit: 1 })
    expect(heldAsOriginal([page(1, ['laid', 'unfit'], ['x'])], member, held)).toEqual({})
  })
  it("reads the pages from the composer: one settled as arXiv's with no commit counted; a muted commit of the generation before not (Codex on #689)", () => {
    // (page 1 laid this generation, nothing of it laid: settled, never committed, so never told `laid`; page 2 shows a commit
    // of the generation before, muted until this one's; page 3 not laid yet)
    const p1 = page(1, ['unfit', 'unwrapped'])
    const old = page(2, ['laid', 'laid', 'unproven'])
    const composed = {
      page: (n: number) => (n === 1 ? p1 : n === 2 ? old : null),
      laid: (n: number) => (n === 2 ? old : null),
      muted: (n: number) => n === 2,
      member,
    }
    expect(heldOn(composed, 3, held)).toEqual({ unfit: 1, unwrapped: 1 })
  })
  it('the other side: a row that failed is lost, not held: counted by viewOf, not here', () => {
    expect(
      heldAsOriginal([page(1, ['laid', 'none', 'none', 'none', 'none', 'none', 'refused'])], member, held),
    ).toEqual({})
  })
})
