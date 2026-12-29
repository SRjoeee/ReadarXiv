// What the reader waits for, as a host draws it beside the display switch (parts.tsx Slots `wait`): its stage by what they can read,
// one number for the whole of the work, and the screen that starts a visit
import { act, createElement, useLayoutEffect } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { App } from '../../src/chrome/App.tsx'
import { createController, INITIAL, type ReaderState, reduce, type SessionEvent } from '../../src/chrome/model.ts'
import { mountChrome } from '../../src/chrome/mount.tsx'
import type { Parts, Wait } from '../../src/chrome/parts.tsx'
import { meter, type Work } from '../../src/chrome/progress.ts'
import { displayShown, heldOf } from '../../src/chrome/status.ts'
import { waiting } from '../../src/chrome/Wait.tsx'
import { stubPopovers } from '../popover-stub.ts'
import { mountElement } from '../render-hook.ts'
import { fakeController, PREFS } from './fake-controller.ts'
import { TEST_PARTS } from './parts.ts'

const prefs = (target: string): SessionEvent => ({ type: 'prefs', prefs: { ...PREFS, target } })
const stage = (progress: number): SessionEvent => ({ type: 'preparing', progress })
const rows = (got: number, total = 20, lost = 0): SessionEvent => ({ type: 'translating', got, total, lost })
const ended = (got: number, o: Partial<Extract<SessionEvent, { type: 'translated' }>> = {}): SessionEvent => ({
  type: 'translated',
  got,
  total: 20,
  lost: 0,
  stopped: null,
  ...o,
})
const laid = (n: number, original = 0): SessionEvent => ({ type: 'layer', state: 'open', laid: n, total: 12, original })
const reads = (target: string): SessionEvent => ({ type: 'reads', target })
const link = (network: boolean): SessionEvent => ({ type: 'link', reconnecting: false, network })
const display = (mode: ReaderState['display']): SessionEvent => ({ type: 'display', mode })
const opened: SessionEvent = { type: 'opened' }

/** a visit told by its events, a second between them: what is told of the wait after each */
function visit(o: Partial<ReaderState> = {}) {
  let s: ReaderState = { ...INITIAL, prefs: { ...PREFS, target: 'zh' }, display: 'bilingual', ...o }
  let now = 0
  const tell = waiting()
  const said: (Wait | null)[] = []
  const look = () => {
    const w = tell(s, now)
    said.push(w)
    return w
  }
  look()
  return {
    said,
    state: () => s,
    stage: () => said.at(-1)?.stage ?? null,
    /** the events told together, then `seconds` of nothing told */
    tell(events: SessionEvent[], seconds = 1) {
      for (const e of events) s = reduce(s, e)
      look()
      for (const end = now + seconds; now < end - 0.05; ) {
        now += 0.1
        look()
      }
      return said.at(-1)?.stage ?? null
    },
  }
}
/** the whole of a first making, as the session tells it, up to its last row */
const making = [
  [stage(0)],
  [stage(0.12)],
  [reads('zh'), { type: 'glance', on: true } as const],
  [stage(0.68)],
  [{ type: 'prepared' } as const, { type: 'coming' } as const, laid(0)],
  [rows(3)],
  [rows(20)],
]

describe('the stage, by what can be read in the display and the language chosen', () => {
  it('a paper made for the first time: the first until a page of the translation is there, the rest until the final page is', () => {
    const v = visit()
    expect(v.stage()).toBe('first')
    expect(v.tell([opened])).toBe('first')
    expect(making.map((e) => v.tell(e))).toEqual(['first', 'first', 'rest', 'rest', 'rest', 'rest', 'rest'])
    expect(v.tell([ended(20)])).toBe('rest')
    expect(v.tell([laid(1)])).toBeNull()
  })

  it('a translation made before: the first until its page is laid, then nothing', () => {
    const v = visit()
    expect(v.tell([opened])).toBe('first')
    expect(v.tell([laid(0), ended(20)])).toBe('first')
    expect(v.tell([laid(1), reads('zh')])).toBeNull()
  })

  it('the original chosen has something to read as soon as it is drawn; with no work under way there is no wait', () => {
    expect(visit({ display: 'original' }).tell([opened])).toBeNull()
    const v = visit({ display: 'original' })
    expect([v.stage(), v.tell([stage(0.12)]), v.tell([opened])]).toEqual(['first', 'first', 'rest'])
    // (the translation chosen then, none of it there: the wait has gone on, and is not told from its start)
    expect(v.tell([display('translation')])).toBe('rest')
  })

  it('another language: the first again, over the pages of the one before it, until a page of its own is there', () => {
    const v = visit()
    v.tell([opened, laid(1), reads('zh'), ended(20)])
    expect(v.stage()).toBeNull()
    expect(v.tell([prefs('ja')])).toBe('first')
    expect(v.tell([rows(4)])).toBe('first')
    expect(v.tell([reads('ja')])).toBe('rest')
    expect(v.tell([ended(20)])).toBeNull()
    // (back to the one read before, whose rows are held: until its page is in place again)
    expect(v.tell([prefs('zh'), ended(20)])).toBe('first')
    expect(v.tell([reads('zh')])).toBeNull()
  })

  it('chosen before the wait is over, another language goes on with it: no way back to the first, nor of the number', () => {
    const v = visit()
    v.tell([opened])
    for (const e of making.slice(0, 4)) v.tell(e)
    const before = v.said.at(-1) as Wait
    expect(v.tell([prefs('ja')])).toBe('rest')
    expect((v.said.at(-1) as Wait).progress).toBeGreaterThanOrEqual(before.progress)
  })

  it('pages the layer shows as arXiv’s by the rule are waited for no longer than the run', () => {
    const v = visit()
    expect(v.tell([opened, rows(2), laid(0, 1)])).toBe('first')
    expect(v.tell([ended(20)])).toBeNull()
  })

  it('a language with every passage failed is waited for no more', () => {
    const v = visit()
    v.tell([opened, laid(1), reads('zh'), ended(20), prefs('ja'), rows(0)])
    expect(v.stage()).toBe('first')
    expect(v.tell([ended(0, { lost: 20 })])).toBeNull()
  })
})

describe('an end told elsewhere withdraws it at once', () => {
  it('a paper that cannot be made, whatever rows come late', () => {
    const v = visit()
    v.tell([opened])
    for (const e of making.slice(0, 4)) v.tell(e)
    expect(v.tell([{ type: 'unavailable', why: 'cannot-prepare', retryAt: null }], 0)).toBeNull()
    expect(v.tell([rows(12)])).toBeNull()
    expect(v.tell([ended(20)])).toBeNull()
  })

  it('a run that failed, over pages or none; the limit of new papers; a language not set; an address with no paper', () => {
    const over = visit()
    over.tell([opened, laid(1), reads('zh'), rows(4)])
    expect(over.tell([ended(4, { stopped: 'network' })], 0)).toBeNull()
    const none = visit()
    none.tell([opened, rows(0)])
    expect(none.tell([ended(0, { stopped: 'network' })], 0)).toBeNull()
    for (const why of ['refused', 'unreachable', 'target'] as const) {
      const v = visit()
      v.tell([opened])
      expect(v.tell([{ type: 'unavailable', why, retryAt: null }], 0)).toBeNull()
    }
    expect(visit({ noPaper: true, phase: 'ready' }).stage()).toBeNull()
  })

  it('the network lost: nothing told while it is, the same wait after it, from the number it had', () => {
    const v = visit()
    v.tell([opened, laid(0), rows(3), reads('zh')], 3)
    const before = v.said.at(-1) as Wait
    expect(v.tell([link(true)], 0)).toBeNull()
    expect(v.tell([], 30)).toBeNull()
    expect(v.tell([link(false)], 0)).toBe('rest')
    expect((v.said.at(-1) as Wait).progress).toBeGreaterThanOrEqual(before.progress)
    // (with no layer yet, it is told as the layer's refusal for now, asked again by itself)
    const w = visit()
    w.tell([opened, stage(0.12), reads('zh')])
    expect(w.tell([{ type: 'unavailable', why: 'network', retryAt: null, self: true }], 0)).toBeNull()
    expect(w.tell([{ type: 'coming' }, stage(0.12)], 0)).toBe('rest')
  })

  it('our server busy is a wait, not an end', () => {
    const v = visit()
    v.tell([opened])
    expect(v.tell([{ type: 'unavailable', why: 'busy', retryAt: 9, self: true }])).toBe('first')
  })
})

describe('the number', () => {
  it('is whole, from 1 to 99, and only grows within a wait, whatever the work goes back to; the next wait begins at its own start', () => {
    const v = visit()
    v.tell([opened])
    for (const e of making) v.tell(e, 4)
    v.tell([prefs('ja')], 4)
    v.tell([stage(0.12)], 4)
    v.tell([{ type: 'prepared' }, rows(20)], 60)
    const ns = v.said.map((w) => w?.progress ?? -1)
    expect(ns.every((n, i) => Number.isInteger(n) && n >= 1 && n <= 99 && (!i || n >= (ns[i - 1] as number)))).toBe(
      true,
    )
    expect(ns.at(-1)).toBeGreaterThan(90)
    v.tell([ended(20), laid(1), reads('ja')])
    expect(v.stage()).toBeNull()
    v.tell([prefs('ko'), rows(0)], 0)
    expect(v.said.at(-1)?.progress).toBeLessThan(10)
  })

  it('is where the step stands that is found under way, and a step goes slower the longer it takes, never past what it owes but to 90', () => {
    const at = (w: Partial<Work>, seconds: number) => {
      const say = meter()
      let n = 0
      for (let t = 0; t <= seconds; t += 0.1) n = say({ place: null, got: 0, total: 0, ...w }, t)
      return n
    }
    // (of 34.3 s in all, 7.6 are behind as the compile begins, 20.7 as the units' layout does)
    expect(at({ place: 0.12 }, 0)).toBeCloseTo(22.2, 1)
    expect(at({ place: 0.68 }, 0)).toBeCloseTo(60.3, 1)
    expect(at({ place: 0.12 }, 10)).toBeLessThan(at({ place: 0.52 }, 0))
    const late = [30, 60, 120, 600].map((s) => at({ place: 0.12 }, s))
    expect(late).toEqual([...late].sort((a, b) => a - b))
    expect(late.at(-1)).toBe(90)
    // (the rows by their count, of a paper made before: 6.1 s in all)
    expect(at({ got: 10, total: 20 }, 0)).toBeLessThan(at({ got: 20, total: 20 }, 0))
  })
})

describe('the state the shell starts from and what settles its display', () => {
  const make = (paper: string, display: ReaderState['display']) =>
    createController({
      open: async () => ({}) as never,
      paper,
      first: { prefs: { ...PREFS, display }, unreadable: false },
      defaults: PREFS,
    }).getState().display

  it('the display of the preferences read before the first paint is chosen in the first frame; the original where there is no paper', () => {
    expect([make('2610.00002', 'bilingual'), make('2610.00002', 'translation'), make('', 'bilingual')]).toEqual([
      'bilingual',
      'translation',
      'original',
    ])
  })

  it('another language counts none of the passages of the one before it, and knows how many there are', () => {
    const s = [opened, rows(12)].reduce(reduce, { ...INITIAL, prefs: { ...PREFS, target: 'zh' } })
    expect(reduce(s, prefs('ja')).translated).toEqual({ got: 0, total: 20 })
    expect(reduce(s, { type: 'prefs', prefs: { ...PREFS, target: 'zh', swapped: true } }).translated).toEqual({
      got: 12,
      total: 20,
    })
  })

  it('a page of the translation read settles the display for the visit, as the reader’s choice does; one in place out of sight does not', () => {
    const s: ReaderState = { ...INITIAL, prefs: PREFS, display: 'translation' }
    expect(reduce(s, reads('zh')).chose).toBe(true)
    expect(reduce({ ...s, display: 'original' }, reads('zh')).chose).toBe(false)
  })
})

describe('a narrow window, whose rule is `shown`', () => {
  const rules = { narrow: 'shown', wait: true } as const
  const narrow = { narrow: true, display: 'bilingual' as const }

  it('starts on the original, which is what is on screen, and moves once a page of a translation made before is there', () => {
    const v = visit(narrow)
    const shown = () => displayShown(v.state(), rules)
    const seen = [shown()]
    for (const e of [[opened], [laid(0), ended(20)], [laid(1), reads('zh')]]) {
      v.tell(e)
      seen.push(shown())
    }
    expect(seen).toEqual(['original', 'original', 'original', 'translation'])
    // (one stage all the while: the original stands there for the translation awaited)
    expect([...new Set(v.said.map((w) => w?.stage))]).toEqual(['first', undefined])
    expect(heldOf(v.state(), rules)).toBe(false)
  })

  it('keeps it through a first making and after it, until the reader chooses; the original there to read, it is the second stage', () => {
    const v = visit(narrow)
    // (its translation asked for, and nothing known yet of where it is: the original stands for it)
    expect([v.tell([opened]), displayShown(v.state(), rules)]).toEqual(['first', 'original'])
    v.tell([stage(0)])
    expect(heldOf(v.state(), rules)).toBe(true)
    // (the session holds it: the original is its display)
    expect(v.tell([display('original')])).toBe('rest')
    for (const e of [...making.slice(3), [ended(20)]]) v.tell(e)
    expect([heldOf(v.state(), rules), displayShown(v.state(), rules), v.stage()]).toEqual([true, 'original', null])
    expect(heldOf({ ...v.state(), chose: true }, rules)).toBe(false)
  })

  it('shows the pane its failure’s card is in', () => {
    const v = visit(narrow)
    v.tell([opened, rows(0), ended(0, { stopped: 'network' })])
    expect([v.state().phase, displayShown(v.state(), rules)]).toEqual(['failed', 'translation'])
  })

  it('is as before for a host that draws no wait: side by side is the translation at once, and a paper made lets the original go', () => {
    const s: ReaderState = { ...INITIAL, prefs: PREFS, narrow: true, display: 'bilingual', phase: 'ready', made: true }
    expect(displayShown(s, { narrow: 'shown' })).toBe('translation')
    expect(displayShown(s, {})).toBe('bilingual')
    expect(heldOf(s, { narrow: 'shown' })).toBe(false)
    expect(heldOf(s, {})).toBe(false)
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

  it('the host draws it right after the switch, and the line at the bar’s foot is the same number, there with the second stage', async () => {
    const wait = vi.fn((now: Wait | null) => createElement('i', { id: 'w' }, now ? `${now.stage} ${now.progress}` : ''))
    const m = await bar({ slots: { wait } }, { phase: 'loading', begun: false })
    const said = () => m.container.querySelector('#w')?.textContent
    expect(m.container.querySelector('.seg.display')?.nextElementSibling?.id).toBe('w')
    expect([said(), m.line().hasAttribute('data-on')]).toEqual(['first 1', false])
    expect(m.container.querySelectorAll('.progress-line').length).toBe(1)
    // (the bar's own, whatever the host makes of the place its words are in)
    expect(m.line().parentElement?.tagName).toBe('HEADER')
    expect(m.container.querySelector('[role=status]')?.textContent).toBe('')
    await act(async () => m.set({ phase: 'preparing', made: true, preparing: { progress: 0.68 }, reads: PREFS.target }))
    expect([said(), m.line().hasAttribute('data-on')]).toEqual(['rest 60', true])
    expect(m.line().style.getPropertyValue('--p')).toBe('0.6')
    const first = m.line()
    // (its end: the line leaves at the length it had)
    await act(async () => m.set({ phase: 'ready', preparing: null, begun: true }))
    expect([said(), m.line().hasAttribute('data-on'), m.line().style.getPropertyValue('--p')]).toEqual([
      '',
      false,
      '0.6',
    ])
    expect(m.line()).toBe(first)
    // (the next wait's is a line of its own)
    await act(async () => m.set({ phase: 'translating', translated: { got: 1, total: 20 } }))
    expect(m.line()).not.toBe(first)
    await m.unmount()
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
      const slots = { lead: createElement(Look), wait: () => createElement(Look) }
      leave = mountChrome(root, { controller, parts: { ...TEST_PARTS, narrow: 'shown', slots } })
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
    const fake = fakeController({ phase: 'preparing', made: true, preparing: { progress: 0.12 }, display: 'original' })
    const seen: number[] = []
    const wait = (now: Wait | null) => {
      if (now) seen.push(now.progress)
      return null
    }
    const { createRoot } = await import('react-dom/client')
    const root = createRoot(document.body.appendChild(document.createElement('div')))
    const { withParts } = await import('./parts.ts')
    const { WaitOf, WaitWords } = await import('../../src/chrome/Wait.tsx')
    await act(async () =>
      root.render(
        withParts(
          createElement(WaitOf, { controller: fake.controller } as never, createElement(WaitWords, { draw: wait })),
        ),
      ),
    )
    await act(async () => vi.advanceTimersByTime(3000))
    expect(seen.at(-1)).toBeGreaterThan(seen[0] as number)
    await act(async () => fake.set({ phase: 'ready', preparing: null, begun: true }))
    expect(vi.getTimerCount()).toBe(0)
    await act(async () => fake.set({ phase: 'translating' }))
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
