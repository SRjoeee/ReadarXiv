// The visit's glance as the reader wires it (reader.ts `glanceSoon`; the glance itself: glance.test.ts, its slot's cover:
// stack.test.ts): begun once the pane has drawn a page of a paper still being prepared, told to the host as one fact (the
// view's `glance`: a translation to read stands on the right before any page of the layer), or a page of the layer waits for rows
// still to be made, told of another language and other settings, and taken off as the reader closes alone; out of sight whatever puts it there (the reader looks at the original, a rule
// holds it, before a page of the glance is drawn or after), it asks nothing, and it goes on as it is seen again. PDF.js, the panes, the original's source, the
// glance's module and what it is given stood in for.
import { createHash } from 'node:crypto'
import { readdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { type PaperDoc as Doc, type Head, read, write } from '@readarxiv/format'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { INITIAL } from '../src/chrome/model.ts'
import { heldOf } from '../src/chrome/status.ts'
import { ATTRIBUTE, decidedFor, renderingOf } from '../src/compose/text-rendering.ts'
import { DEFAULTS } from '../src/prefs.ts'
import type { Reader } from '../src/reader.ts'
import { layerOf, paperDoc, prepareOf, runOf } from './helpers/doc.ts'
import { pass } from './helpers/pass.ts'

/** each glance the reader made (what it was given, its disposes), and the panes' listeners; each source of the original's
 *  own word that it is refused, and what an opening of the original waits for (none: opened at once) */
const { seen } = vi.hoisted(() => ({
  seen: {
    refused: [] as ((e: { kind: string }) => void)[],
    gate: null as Promise<void> | null,
    glances: [] as {
      deps: {
        told(n: number): void
        ask(units: readonly object[], page: number, lang: string, signal: AbortSignal): Promise<readonly object[]>
        lang(): string
        served: { faces: object }
        note?(step: string): void
        may(n: number): boolean
      }
      disposed: number
      /** whether it goes on, by the reader's word, and how often it was told to anew */
      on: boolean
      starts: number
      /** each word of it, told again as it is or not */
      words: boolean[]
      /** how often it was told that the language or the settings may be others */
      settings: number
    }[],
    on: [] as [string, (e: object) => void][],
    /** the served faces made, each by how often it was let go */
    faces: [] as number[],
    /** the right's slots: what each shows, what lies over it, and whether it is in view */
    slots: new Map<number, { showing: string; covering: string | null; out?: boolean }>(),
    /** the displays the panes were given, and each going on and stopping of a glance, in the order they came */
    order: [] as string[],
    /** the pages of the layer that wait for rows, as the composer says it, and who it tells so */
    waits: new Set<number>(),
    /** the pages of the layer that came to nothing, as the composer says it */
    settled: new Set<number>(),
    /** its rows ended and a page of it in place, as the composer says it */
    over: false,
    waiting: [] as ((e: { n: number }) => void)[],
  },
}))
vi.mock('../src/pdfjs/kit.ts', async (real) => ({
  ...(await real<object>()),
  loadKit: () =>
    Promise.resolve({
      sheet: '',
      lib: {},
      options: (role: string) => ({ role }),
      release: () => {},
      retire: () => {},
      opened: () => {},
      destroy: () => {},
      workers: 0,
    }),
}))
vi.mock('../src/bytes/ranged.ts', async (real) => ({
  ...(await real<object>()),
  openRanged: () => ({
    promise: (seen.gate ?? Promise.resolve()).then(() => ({
      numPages: 2,
      getMetadata: async () => null,
      getOutline: async () => null,
      getDestination: async () => null,
    })),
    opened: true,
    onProgress: null,
    destroy: async () => {},
  }),
}))
vi.mock('../src/bytes/proven.ts', async (real) => ({
  ...(await real<object>()),
  provenSource: (o: { refused(e: { kind: string }): void }) => {
    seen.refused.push(o.refused)
    return {
      read: () => new Promise<Uint8Array>(() => {}),
      bound: { total: 3233, etag: null },
      refusal: null,
      abort() {},
      prove: async () => true,
      digested: { chunks: 0, proven: 0 },
      counts: { asks: 0, bytes: 0, retries: 0 },
      proven: { origins: {} },
      whole: () => new Promise<Uint8Array>(() => {}),
    }
  },
}))
// (the panes and each side's stack: every call answered, the listeners kept for the test to tell)
vi.mock('../src/panes/panes.ts', async (real) => {
  const stub = (top: boolean, right = false): object =>
    new Proxy(
      {},
      {
        get: (_, name) => {
          if (name === 'then') return undefined
          if (name === 'on')
            return (k: string, f: (e: object) => void) => {
              if (top) seen.on.push([k, f])
              else if (right) seen.on.push([`right ${k}`, f])
              return () => {}
            }
          if (name === 'reading') return () => null
          if (name === 'containerOf') return () => document.createElement('div')
          if (name === 'near') return (n: number) => seen.slots.has(n)
          if (name === 'inView') return (n: number) => !!seen.slots.get(n) && !seen.slots.get(n)?.out
          if (name === 'pages') return seen.slots.size
          if (name === 'showing') return (n: number) => seen.slots.get(n)?.showing ?? null
          if (name === 'covering') return (n: number) => seen.slots.get(n)?.covering ?? null
          if (name === 'setDisplay')
            return (d: string) => {
              if (seen.order.at(-1) === d) return
              seen.order.push(d)
              // (the panes put their pages back at the reader's place two frames after, panes.ts `relayout`)
              requestAnimationFrame(() => requestAnimationFrame(() => seen.order.push(`${d} at its place`)))
            }
          if (name === 'left' || name === 'right') return stub(false, name === 'right')
          return () => true
        },
      },
    )
  return { ...(await real<object>()), createPanes: () => stub(true) }
})
vi.mock('../src/glance/glance.ts', () => ({
  glance: (deps: (typeof seen.glances)[number]['deps']) => {
    const mine = { deps, disposed: 0, on: false, starts: 0, words: [] as boolean[], settings: 0 }
    seen.glances.push(mine)
    return {
      run: (on: boolean) => {
        mine.words.push(on)
        if (on === mine.on) return
        mine.on = on
        mine.starts += Number(on)
        seen.order.push(on ? 'on' : 'off')
      },
      asked: () => void mine.settings++,
      dispose: () => void mine.disposed++,
    }
  },
}))
vi.mock('../src/compose/served.ts', () => ({
  createServed: () => {
    seen.faces.push(0)
    const n = seen.faces.length - 1
    const dispose = () => {
      seen.faces[n] = (seen.faces[n] ?? 0) + 1
    }
    return { faces: { dispose } }
  },
}))
vi.mock('../src/compose/typeset.ts', () => ({ warmTypeset: () => [], typesetLay: () => new Promise(() => {}) }))
// (the stand-in's composed document has no groups: a layer is held and open, nothing of it laid)
vi.mock('../src/compose/groups.ts', () => ({ groupsOf: () => ({ ready: Promise.resolve() }) }))
vi.mock('../src/compose/composer.ts', async (real) => {
  const C = await real<typeof import('../src/compose/composer.ts')>()
  return {
    ...C,
    createComposer: (o: Parameters<typeof C.createComposer>[0]) => {
      const c = C.createComposer(o)
      const on = ((k: string, f: never) => {
        if (k === 'waits') seen.waiting.push(f)
        return c.on(k as never, f)
      }) as typeof c.on
      return {
        ...c,
        on,
        waits: (n: number) => seen.waits.has(n),
        settled: (n: number) => seen.settled.has(n),
        over: () => seen.over,
      }
    },
  }
})
const { openReader } = await import('../src/reader.ts')

/** the heads the server has, by their path: each a sample's over other parts */
const heads = new Map<string, Uint8Array>()
/** what an object's read waits for, by its path (none: read at once) */
const slow = new Map<string, Promise<void>>()
const FIXTURE = join(dirname(fileURLToPath(import.meta.url)), '../e2e/fixtures/s1-columns/bundle/')
const sha = (b: Uint8Array) => createHash('sha256').update(b).digest('hex')
/** the document of a paper whose layer is in, its head's parts these (null: none for the page) */
function readyDoc(rev: number, ...has: boolean[]) {
  const file = new Uint8Array(readFileSync(FIXTURE + readdirSync(FIXTURE).find((f) => f.endsWith('.head'))))
  const head = read('head', file, sha(file)) as Head
  const bytes = write('head', { ...head, parts: has.map((x) => (x ? (head.parts.find(Boolean) ?? null) : null)) }).bytes
  const catalog = { path: `p/2600_00001v1/x/${sha(bytes)}`, sha256: sha(bytes), bytes: bytes.length }
  heads.set(`/api/v2/o/${catalog.path}`, bytes)
  return paperDoc({ rev, prepare: prepareOf({ state: 'done' }), layer: layerOf({ catalog }) })
}

/** our server stood in for: the follow's stream, each document a frame the test writes, and the heads; anything else never
 *  answered */
function server() {
  const streams: ReadableStreamDefaultController<Uint8Array>[] = []
  return {
    fetch: async (url: string): Promise<Response> =>
      url.startsWith('/api/v2/papers/')
        ? new Response(new ReadableStream<Uint8Array>({ start: (c) => void streams.push(c) }), {
            headers: { 'content-type': 'text/event-stream' },
          })
        : heads.has(url.split('?')[0] as string)
          ? (slow.get(url) ?? Promise.resolve()).then(
              () => new Response(heads.get(url.split('?')[0] as string)?.slice()),
            )
          : new Promise(() => {}),
    tell: (d: Doc) => streams.at(-1)?.enqueue(new TextEncoder().encode(`data: ${JSON.stringify(d)}\n\n`)),
  }
}
/** the paper being prepared: no layer yet */
const COLD = paperDoc({ prepare: prepareOf({ state: 'running', stage: 'compiling' }) })

let reader: Reader | null = null
/** the server of the reader last opened: a test tells it the paper's next document */
let told: ReturnType<typeof server> | null = null
beforeEach(() => {
  seen.glances.length = seen.on.length = seen.refused.length = asks.length = seen.order.length = seen.faces.length = 0
  seen.gate = null
  seen.slots.clear()
  seen.waits.clear()
  seen.settled.clear()
  seen.over = false
  seen.waiting.length = 0
  slow.clear()
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date', 'performance'] })
})
afterEach(async () => {
  reader?.close()
  reader = null
  await pass()
  document.body.replaceChildren()
  vi.useRealTimers()
})
/** what the host's glance was asked, each ask as it came */
const asks: [units: readonly object[], o: object][] = []
/** a reader of the paper being prepared (or of the document given) on `root`, its original open; `glance` whether its host
 *  gives one; `engine` the host's typesetter (null: the reader's own, its code with the served faces) */
async function opened(
  glance = true,
  doc: Doc = COLD,
  root = document.createElement('div'),
  engine: object | null = {},
) {
  const s = server()
  told = s
  document.body.append(root)
  const r = openReader(root, {
    host: {
      fetch: s.fetch,
      original: (ref) => `https://arxiv.org/pdf/${ref}`,
      origins: () => [{ name: 'one', url: 'https://one.test/pdf/2600.00001v1' }],
      unproven: async () => 'same',
      prefs: {
        read: async () => ({ ...DEFAULTS, display: 'bilingual', target: 'de' }),
        write: async () => {},
        watch: () => () => {},
      },
      ...(glance
        ? {
            glance: async (units: readonly object[], o: object) => {
              asks.push([units, o])
              return []
            },
          }
        : {}),
    },
    paper: '2600.00001v1',
    visit: { display: 'bilingual' },
    ...(engine ? { engine } : {}),
  })
  reader = r
  await pass()
  s.tell(doc)
  await pass(2000)
  expect(r.state().original.s).toBe('open')
  return r
}
/** passed until `ok`: an object is held to its digest off the main thread, so bounded by real time */
const until = async (ok: () => boolean) => {
  const end = Number(process.hrtime.bigint() / 1_000_000n) + 3_000
  while (!ok() && Number(process.hrtime.bigint() / 1_000_000n) < end) await pass()
  expect(ok()).toBe(true)
}
/** the pane's first page drawn, as the panes tell it */
const drawn = () => {
  for (const [k, f] of seen.on) if (k === 'drawn') f({ side: 'left', page: 1 })
}

describe('the visit’s glance, as the reader begins it, tells it and takes it off', () => {
  it('is begun once, when the pane has drawn a page of a paper still being prepared, and never where the host gives none', async () => {
    const r = await opened()
    expect(seen.glances).toHaveLength(0)
    drawn()
    await pass()
    expect(seen.glances).toHaveLength(1)
    expect(seen.glances[0]?.on).toBe(true)
    expect(r.state().view.glance).toBe(false)
    drawn()
    await pass()
    expect(seen.glances).toHaveLength(1)
    r.close()
    reader = null
    await pass()
    await opened(false)
    drawn()
    await pass()
    expect(seen.glances).toHaveLength(1)
  })

  it('keeps its word of how its text is drawn when the probe of a reader closed before it, on the same root, ends after', async () => {
    const root = document.createElement('div')
    const r = await opened(true, COLD, root)
    drawn()
    await pass()
    let end = () => {}
    const late = new Promise<null>((f) => {
      end = () => f(null)
    })
    // (its probe's face still on its way, and none to be had once the reader has let its faces go: served.ts)
    const old = decidedFor(root, { classOf: () => 'c', ...seen.glances[0]?.deps.served.faces, probeFace: () => late })
    r.close()
    await pass()
    await opened(true, COLD, root)
    root.setAttribute(ATTRIBUTE, 'auto')
    expect(root.childElementCount).toBeGreaterThan(0)
    end()
    await old
    expect(renderingOf(root)).toBe('auto')
    // (it goes as the reader it is of closes)
    reader?.close()
    await pass()
    expect(root.hasAttribute(ATTRIBUTE)).toBe(false)
  })

  it.each([
    [false, 0],
    [true, 1],
  ])(
    'is of the build before it is of the host: in a build that says `__AXT_GLANCE__` is %s, a host that gives a glance has %i begun (a build that says false has no module of the glance’s own and begins none, whatever its host gives; one that says nothing has what its host gives)',
    async (built, begun) => {
      vi.stubGlobal('__AXT_GLANCE__', built)
      try {
        const r = await opened()
        drawn()
        await pass()
        expect(seen.glances).toHaveLength(begun)
        expect(r.state().view.glance).toBe(false)
      } finally {
        vi.unstubAllGlobals()
      }
    },
  )

  it('adds nothing to what a host with no glance is told: the view’s `glance` is a fact of a host that gives one, there from the first as false, and no key of the view where it gives none', async () => {
    const off = await opened(false)
    expect('glance' in off.state().view).toBe(false)
    expect(Object.keys(off.state().view)).toEqual([
      'display',
      'sync',
      'scale',
      'zoom',
      'narrow',
      'sides',
      'outline',
      'back',
      'reads',
    ])
    drawn()
    await pass()
    expect('glance' in off.state().view).toBe(false)
    off.close()
    reader = null
    await pass()
    const on = await opened()
    expect(on.state().view.glance).toBe(false)
    expect(Object.keys(on.state().view).at(-1)).toBe('glance')
  })

  it('tells the host one fact once a page of it is drawn: a translation to read stands on the right, whatever more of it is drawn', async () => {
    const r = await opened()
    drawn()
    await pass()
    const g = seen.glances[0]
    g?.deps.told(1)
    await pass()
    expect(r.state().view.glance).toBe(true)
    g?.deps.told(2)
    await pass()
    expect(r.state().view.glance).toBe(true)
    expect(g?.disposed).toBe(0)
  })

  it('tells it of whichever page is drawn first, the second as the first: a visit whose first page’s ask failed has a translation to read all the same', async () => {
    const r = await opened()
    drawn()
    await pass()
    seen.glances[0]?.deps.told(2)
    await pass()
    expect(r.state().view.glance).toBe(true)
  })

  it('says that a page of it was drawn in this opening, and nothing of the page in view: the host’s hold of the original, whenever it comes, leaves the fact true and both panes shown, where a hold with no page of it drawn shows the original', async () => {
    const none = await opened()
    drawn()
    await pass()
    none.do({ do: 'hold', on: true })
    await pass()
    expect([none.state().view.glance, none.state().view.display]).toEqual([false, 'original'])
    none.close()
    reader = null
    await pass()
    seen.glances.length = seen.on.length = 0
    const r = await opened()
    drawn()
    await pass()
    seen.glances[0]?.deps.told(1)
    await pass()
    // (nothing tells the reader where the page drawn goes far and its cover with it: stack.test.ts; the hold comes then)
    r.do({ do: 'hold', on: true })
    await pass()
    expect([r.state().view.glance, r.state().view.display]).toEqual([true, 'bilingual'])
    r.do({ do: 'hold', on: false })
    await pass()
    expect([r.state().view.glance, r.state().view.display]).toEqual([true, 'bilingual'])
  })

  it('marks the time each page’s glance was first drawn, the third as the first', async () => {
    const r = await opened()
    drawn()
    await pass()
    for (const n of [1, 3]) seen.glances[0]?.deps.told(n)
    await pass()
    expect(['at.glance1', 'at.glance2', 'at.glance3'].map((k) => k in r.probe())).toEqual([true, false, true])
  })

  it('keeps the visit’s record on the clock of its other moments: that the glance was begun and its code came, each step the glance notes of a page under `at.glance.p<n>.<step>`, a step’s first time alone', async () => {
    const r = await opened()
    expect(Object.keys(r.probe()).filter((k) => k.startsWith('at.glance'))).toEqual([])
    drawn()
    await pass()
    const g = seen.glances[0]
    await pass(40)
    g?.deps.note?.('p2.in1')
    const first = r.probe()['at.glance.p2.in1']
    await pass(40)
    g?.deps.note?.('p2.in1')
    g?.deps.note?.('p2.err1.s503.after1000')
    const at = r.probe()
    expect(Object.keys(at).filter((k) => k.startsWith('at.glance'))).toEqual([
      'at.glance.begun',
      'at.glance.code',
      'at.glance.p2.in1',
      'at.glance.p2.err1.s503.after1000',
    ])
    expect(at['at.glance.p2.in1']).toBe(first)
    expect(Number(at['at.glance.p2.err1.s503.after1000'])).toBe(Number(first) + 40)
    expect(Number(at['at.glance.begun'])).toBeLessThanOrEqual(Number(at['at.glance.code']))
    // (the layer's coming, as the reader has it: the moment after which no page of the glance is begun)
    await pass(40)
    told?.tell(
      paperDoc({
        rev: 2,
        prepare: prepareOf({ state: 'done' }),
        layer: layerOf({ catalog: { path: 'c', sha256: 'a'.repeat(64), bytes: 1 } }),
      }),
    )
    await pass()
    expect(Number(r.probe()['at.glance.layer'])).toBeGreaterThan(Number(at['at.glance.p2.err1.s503.after1000']))
    expect('at.glance.none.prepare-done' in r.probe()).toBe(false)
  })

  it('says why a visit has none, once the original’s first page is drawn: the paper’s prepare is not running, and nothing where the host gives no glance', async () => {
    const r = await opened(true, paperDoc({ prepare: prepareOf({ state: 'failed', why: 'internal' }) }))
    expect(Object.keys(r.probe()).filter((k) => k.startsWith('at.glance'))).toEqual([])
    drawn()
    await pass()
    expect(seen.glances).toHaveLength(0)
    expect(Object.keys(r.probe()).filter((k) => k.startsWith('at.glance'))).toEqual(['at.glance.none.prepare-failed'])
    r.close()
    reader = null
    await pass()
    seen.on.length = 0
    const off = await opened(false, paperDoc({ prepare: prepareOf({ state: 'failed', why: 'internal' }) }))
    drawn()
    await pass()
    expect(Object.keys(off.probe()).filter((k) => k.startsWith('at.glance'))).toEqual([])
  })

  it('asks the host for the page the glance asks for, of this paper and in the language it asks for, the glance’s own signal handed on: the units as given, nothing of another page', async () => {
    await opened()
    drawn()
    await pass()
    const g = seen.glances[0]
    const units = [{ id: 'a' }, { id: 'b' }]
    const gone = new AbortController()
    for (const [page, to] of [
      [2, 'de'],
      [3, 'fr'],
    ] as const)
      await g?.deps.ask(units, page, to, gone.signal)
    expect(asks).toEqual([
      [units, { paper: '2600.00001v1', page: 2, target: 'de', signal: gone.signal }],
      [units, { paper: '2600.00001v1', page: 3, target: 'fr', signal: gone.signal }],
    ])
    expect(asks[0]?.[0]).toBe(units)
    for (const [, o] of asks) expect((o as { signal: AbortSignal }).signal).toBe(gone.signal)
    expect(g?.deps.lang()).toBe('de')
  })

  it('holds that fact only while the original its pages are drawn over is open: taken back the moment that original goes (its file proved another, opened again), whatever the glance says or does not, while it is opened again, once it is open with no page of it drawn yet, and where it cannot be opened', async () => {
    const r = await opened()
    drawn()
    await pass()
    const g = seen.glances[0]
    g?.deps.told(2)
    await pass()
    expect([r.state().original.s, r.state().view.glance]).toEqual(['open', true])
    // (the file's bytes are not the paper's: the original let go and opened again, its open not answered yet)
    let open = () => {}
    seen.gate = new Promise<void>((f) => {
      open = f
    })
    seen.refused.at(-1)?.({ kind: 'digest' })
    await pass()
    expect([r.state().original.s, r.state().view.glance]).toEqual(['opening', false])
    // (open again, no page of it drawn: nothing to read yet)
    open()
    await pass()
    expect([r.state().original.s, r.state().view.glance]).toEqual(['open', false])
    expect([g?.disposed, seen.glances.length]).toEqual([0, 1])
    // (a page of the opening now drawn with its glance: told again)
    g?.deps.told(1)
    await pass()
    expect(r.state().view.glance).toBe(true)
    // (that opening's file not to be had: no original, nothing of a glance over it)
    seen.refused.at(-1)?.({ kind: 'missing' })
    await pass()
    expect([r.state().original.s, r.state().view.glance]).toEqual(['failed', false])
  })

  it('is the visit’s in whatever language its reader asks: told of another and in it from then, what they have read of it no less read', async () => {
    const r = await opened()
    drawn()
    await pass()
    const g = seen.glances[0]
    g?.deps.told(1)
    await pass()
    expect([r.state().view.glance, g?.deps.lang()]).toEqual([true, 'de'])
    const words = g?.settings ?? 0
    r.do({ do: 'set', prefs: { target: 'fr' } })
    await pass()
    expect([g?.deps.lang(), (g?.settings ?? 0) > words, g?.on, g?.disposed]).toEqual(['fr', true, true, 0])
    expect(r.state().view.glance).toBe(true)
    drawn()
    await pass()
    expect(seen.glances).toHaveLength(1)
  })

  /** the display the reader chooses */
  const choose = (r: Reader, display: 'original' | 'translation' | 'bilingual') =>
    r.do({ do: 'set', prefs: { display } })

  /** a page of the right's in view, or out of it: what it shows, and what lies over it */
  const stands = async (r: Reader, n: number, showing: string, covering: string | null = null, out = false) => {
    seen.slots.set(n, { showing, covering, out })
    for (const [k, f] of seen.on) if (k === 'right shown') f({ n, key: covering ?? showing })
    await pass()
    return r.state().view.reads
  }

  it('tells what the pages in view have to read, by the picture each shows: of the language asked for alone, and of none out of view, near or not', async () => {
    const r = await opened()
    expect(r.state().view.reads).toBe('none')
    expect(await stands(r, 1, 'original')).toBe('none')
    // (the page after it laid first, its top under the view's foot; scrolled to, the two in view)
    expect(await stands(r, 2, 'laid:de:4', null, true)).toBe('none')
    seen.slots.set(2, { showing: 'laid:de:4', covering: null })
    for (const [k, f] of seen.on) if (k === 'right view') f({ n: 2, on: true })
    await pass()
    expect(r.state().view.reads).toBe('some')
    expect(await stands(r, 1, 'original', 'glance:de:1,2;')).toBe('some')
    expect(await stands(r, 1, 'laid:de:5')).toBe('all')
    r.do({ do: 'set', prefs: { target: 'fr' } })
    await pass()
    expect(r.state().view.reads).toBe('none')
    expect(await stands(r, 1, 'laid:fr:6')).toBe('some')
    expect(await stands(r, 2, 'laid:fr:7')).toBe('all')
  })

  it('tells the original shown alone as something to read once a page is drawn, not as it is opened', async () => {
    const r = await opened()
    choose(r, 'original')
    await pass()
    expect([r.state().original.s, r.state().view.reads]).toEqual(['open', 'none'])
    drawn()
    await pass()
    expect(r.state().view.reads).toBe('some')
  })

  it('tells a page as it stays where the layer has no part for it, or it came to nothing; a glance over one whose page is to come is not', async () => {
    const doc = readyDoc(2, true, false)
    if (doc.layer) doc.layer = { ...doc.layer, units: [{ path: 'u', sha256: 'b'.repeat(64), bytes: 1 }] }
    const r = await opened(false, { ...doc, targets: { de: runOf({ state: 'running' }) } })
    await until(() => r.state().layer.s === 'ready')
    await until(() => seen.waiting.length > 0)
    expect(await stands(r, 1, 'original', null, true)).toBe('none')
    expect(await stands(r, 2, 'original')).toBe('all')
    expect(await stands(r, 1, 'original')).toBe('none')
    seen.settled.add(1)
    expect(await stands(r, 1, 'original')).toBe('all')
    seen.settled.delete(1)
    expect(await stands(r, 1, 'original', 'glance:de:1;')).toBe('some')
    // (its rows ended and a page of it in place: a page scrolled to is a load of its own; a glance, or another language, is still
    // to give way)
    seen.over = true
    expect(await stands(r, 1, 'original')).toBe('all')
    expect(await stands(r, 1, 'original', 'glance:de:1;')).toBe('some')
    expect(await stands(r, 1, 'laid:fr:3')).toBe('none')
  })

  it('is kept where its reader looks at the original and comes back: out of sight and not taken off, the one glance there again at the return, its pages looked at anew once the pane is back on screen at its reader’s place and not before, whether a page of it was drawn yet or not', async () => {
    const r = await opened()
    drawn()
    await pass()
    const g = seen.glances[0]
    choose(r, 'original')
    await pass()
    expect([r.state().view.display, g?.disposed]).toEqual(['original', 0])
    // (its pane out of sight: nothing is asked)
    expect([g?.on, g?.starts]).toEqual([false, 1])
    choose(r, 'bilingual')
    await pass()
    expect([g?.on, g?.starts]).toEqual([true, 2])
    expect(seen.order.slice(-3)).toEqual(['bilingual', 'bilingual at its place', 'on'])
    expect([r.state().view.display, r.state().view.glance]).toEqual(['bilingual', false])
    g?.deps.told(1)
    choose(r, 'original')
    await pass()
    expect([r.state().view.display, r.state().view.glance]).toEqual(['original', true])
    // (the translation alone, as a narrow window's reader has it)
    choose(r, 'translation')
    await pass()
    expect([g?.on, g?.starts]).toEqual([true, 3])
    expect(seen.order.slice(-3)).toEqual(['translation', 'translation at its place', 'on'])
    expect([g?.disposed, seen.glances.length]).toEqual([0, 1])
    // (back at the translation and gone from it again before the panes have their pages at their place: not looked at)
    choose(r, 'original')
    await pass()
    choose(r, 'bilingual')
    await Promise.resolve()
    choose(r, 'original')
    await pass()
    expect([g?.on, g?.starts]).toEqual([false, 3])
  })

  it('is told of the settings where they change, by a word of their own: it goes on as it did', async () => {
    const r = await opened()
    drawn()
    await pass()
    const g = seen.glances[0]
    const settings = g?.settings ?? 0
    r.do({
      do: 'set',
      prefs: { classes: { figures: true, tables: true, heads: true, references: true, names: false } },
    })
    await pass()
    expect([(g?.settings ?? 0) > settings, g?.on, g?.disposed]).toEqual([true, true, 0])
  })

  it('is not begun while its reader looks at the original, and is once they come back', async () => {
    const r = await opened()
    choose(r, 'original')
    drawn()
    await pass()
    expect(seen.glances).toHaveLength(0)
    choose(r, 'bilingual')
    await pass()
    expect(seen.glances).toHaveLength(1)
  })

  it('is not begun in a narrow window until its reader chooses the translation (the host’s hold while the paper is made, docs/PDF-READER.md §5; built with the glance): no glance and not one ask however long they stay, one begun as they choose, and kept as they look at the original and come back', async () => {
    vi.stubGlobal('__AXT_GLANCE__', true)
    try {
      const making = { ...INITIAL, available: true, phase: 'preparing' as const, preparing: { progress: null } }
      const held = (chose: boolean) =>
        heldOf({ ...making, narrow: true, chose }, { narrow: 'shown', refusal: 'original' })
      const r = await opened()
      r.do({ do: 'hold', on: held(false) })
      drawn()
      await pass(60_000)
      expect([r.state().view.display, r.state().view.glance]).toEqual(['original', false])
      expect([seen.glances.length, asks.length]).toEqual([0, 0])
      choose(r, 'translation')
      r.do({ do: 'hold', on: held(true) })
      await pass()
      expect([r.state().view.display, seen.glances.length]).toEqual(['translation', 1])
      seen.glances[0]?.deps.told(1)
      for (const display of ['original', 'translation'] as const) {
        choose(r, display)
        await pass()
        expect([r.state().view.display, r.state().view.glance]).toEqual([display, true])
      }
      expect([seen.glances.length, seen.glances[0]?.disposed]).toEqual([1, 0])
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it.each([
    [
      'the host’s hold for now',
      (r: Reader) => r.do({ do: 'hold', on: true }),
      (r: Reader) => r.do({ do: 'hold', on: false }),
    ],
    [
      'the paper refused for good',
      () => told?.tell(paperDoc({ rev: 2, prepare: prepareOf({ state: 'failed', why: 'no-source' }) })),
      null,
    ],
  ])(
    'is out of sight and no more where the original is held before its reader has had a page of it: it stays, asks nothing, and is looked at anew as the hold ends, though it came as the glance’s code was still loading; where they have had one the pane is kept: %s',
    async (_, hold, end) => {
      for (const one of [false, true])
        for (const soon of [false, true]) {
          if (soon && one) continue
          seen.glances.length = seen.on.length = 0
          const r = await opened()
          drawn()
          if (!soon) await pass()
          if (one) seen.glances[0]?.deps.told(1)
          hold(r)
          await pass()
          const g = seen.glances[0]
          expect([seen.glances.length, r.state().view.display, g?.on, g?.disposed]).toEqual([
            1,
            one ? 'bilingual' : 'original',
            one,
            0,
          ])
          expect(r.state().view.glance).toBe(one)
          if (end) {
            const starts = g?.starts ?? 0
            end(r)
            await pass()
            expect([r.state().view.display, g?.on, g?.disposed]).toEqual(['bilingual', true, 0])
            expect([g?.starts, seen.glances.length]).toEqual([starts + Number(!one), 1])
          }
          r.close()
          reader = null
          await pass()
        }
    },
  )

  it('may ask of no page once a layer is named, its head not read, and not before, nothing of it taken off nor stopped (a page is laid anew by other settings yet); and of each again where the layer is withdrawn and the paper prepared again', async () => {
    const r = await opened()
    drawn()
    await pass()
    const g = seen.glances[0]
    g?.deps.told(1)
    choose(r, 'original')
    choose(r, 'bilingual')
    await pass()
    expect(g?.on).toBe(true)
    told?.tell(
      paperDoc({
        rev: 2,
        prepare: prepareOf({ state: 'done' }),
        layer: layerOf({ catalog: { path: 'c', sha256: 'a'.repeat(64), bytes: 1 } }),
      }),
    )
    await pass()
    expect([g?.on, g?.deps.may(1), g?.disposed, r.state().view.glance]).toEqual([true, false, 0, true])
    told?.tell(paperDoc({ rev: 3, prepare: prepareOf({ state: 'running' }), layer: null }))
    await pass()
    expect([r.state().layer.s, g?.on, g?.deps.may(1), g?.disposed]).toEqual(['preparing', true, true, 0])
  })

  it('may ask of the pages alone that the layer in the reader’s hands has no part for, by its head once read: whatever the document says of a layer to come, and by the next head once that is read; it goes on with none left to ask of, for a change of what is translated', async () => {
    const r = await opened()
    drawn()
    await pass()
    const g = seen.glances[0]
    const may = () => [1, 2].map((n) => g?.deps.may(n))
    expect([g?.on, may()]).toEqual([true, [true, true]])
    const first = readyDoc(2, true, false)
    told?.tell(first)
    await pass()
    // (its head not read yet or read: page 1 is to have its final page either way)
    expect(may()[0]).toBe(false)
    await until(() => may()[1] === true)
    expect([may(), g?.on]).toEqual([[false, true], true])
    await pass()
    // (prepared anew in the background, the document naming no layer meanwhile: the one held says it still)
    const running = prepareOf({ state: 'running', stage: 'compiling', attempt: 2 })
    told?.tell(paperDoc({ rev: 3, prepare: running }))
    await pass()
    expect([r.state().layer.s, may(), g?.on]).toEqual(['ready', [false, true], true])
    // (the next one has both)
    told?.tell(readyDoc(4, true, true))
    await until(() => may()[1] === false)
    await pass()
    expect([may(), g?.on]).toEqual([[false, false], true])
    told?.tell(readyDoc(5, false, true))
    await until(() => may()[0] === true)
    await pass()
    expect([may(), g?.on]).toEqual([[true, false], true])
    r.do({ do: 'set', prefs: { display: 'original' } })
    await pass()
    expect([may(), g?.on]).toEqual([[false, false], false])
  })

  it('may ask of a page of the layer that waits for rows our server has yet to make, of that page alone, and is begun for one where the layer was made before the visit; not while a row our server has is still to be read, nor once the page waits for none', async () => {
    const bytes = new TextEncoder().encode('{"rows":[]}')
    const row = { path: `p/2600_00001v1/rows/${sha(bytes)}`, sha256: sha(bytes), bytes: bytes.length }
    heads.set(`/api/v2/o/${row.path}`, bytes)
    let read = () => {}
    slow.set(`/api/v2/o/${row.path}`, new Promise((f) => (read = f)))
    const doc = readyDoc(2, true, true)
    const units = [{ path: 'u', sha256: 'b'.repeat(64), bytes: 1 }]
    if (doc.layer) doc.layer = { ...doc.layer, units }
    await opened(true, { ...doc, targets: { de: runOf({ state: 'running', rows: [row] }) } })
    drawn()
    await pass()
    const waits = async (...ns: number[]) => {
      seen.waits = new Set(ns)
      for (const n of ns) for (const f of seen.waiting) f({ n })
      await pass()
    }
    expect(seen.waiting.length).toBe(1)
    await waits(2)
    expect(seen.glances).toHaveLength(0)
    read()
    const end = Number(process.hrtime.bigint() / 1_000_000n) + 3_000
    while (!seen.glances.length && Number(process.hrtime.bigint() / 1_000_000n) < end) await waits(2)
    const g = seen.glances[0]
    expect([seen.glances.length, g?.on, g?.deps.may(1), g?.deps.may(2)]).toEqual([1, true, false, true])
    await waits()
    expect([g?.on, g?.deps.may(2)]).toEqual([true, false])
    // (another file of rows named since, not read yet: the page's may be among them. Its bytes in, and none of its rows: asked)
    await waits(2)
    expect(g?.deps.may(2)).toBe(true)
    const more = new TextEncoder().encode('{"rows": []}')
    const next = { path: `p/2600_00001v1/rows/${sha(more)}`, sha256: sha(more), bytes: more.length }
    heads.set(`/api/v2/o/${next.path}`, more)
    let come = () => {}
    slow.set(`/api/v2/o/${next.path}`, new Promise((f) => (come = f)))
    told?.tell({ ...doc, rev: 3, targets: { de: runOf({ state: 'running', rows: [row, next] }) } })
    await pass()
    expect(g?.deps.may(2)).toBe(false)
    come()
    await until(() => g?.deps.may(2) === true)
  })

  it('is begun as the browser is online again for the page that came to wait while it was not, its reader staying there', async () => {
    const doc = readyDoc(2, true, true)
    const units = [{ path: 'u', sha256: 'b'.repeat(64), bytes: 1 }]
    if (doc.layer) doc.layer = { ...doc.layer, units }
    await opened(true, { ...doc, targets: { de: runOf({ state: 'running', rows: [] }) } })
    drawn()
    await until(() => seen.waiting.length > 0)
    window.dispatchEvent(new Event('offline'))
    await pass()
    seen.waits = new Set([2])
    for (const f of seen.waiting) f({ n: 2 })
    await pass()
    expect(seen.glances).toHaveLength(0)
    window.dispatchEvent(new Event('online'))
    await pass()
    expect([seen.glances.length, seen.glances[0]?.on, seen.glances[0]?.deps.may(2)]).toEqual([1, true, true])
  })

  it('is stopped while the document is in the background or the browser offline and goes on once it is back; one whose first page is drawn there is begun as it comes to the foreground', async () => {
    let hidden = false
    vi.spyOn(document, 'visibilityState', 'get').mockImplementation(() => (hidden ? 'hidden' : 'visible'))
    const turn = async (off: boolean) => {
      hidden = off
      document.dispatchEvent(new Event('visibilitychange'))
      await pass()
    }
    const r = await opened()
    drawn()
    await pass()
    const g = seen.glances[0]
    expect(g?.on).toBe(true)
    await turn(true)
    expect([g?.on, g?.disposed]).toEqual([false, 0])
    // (a hold let go there, say: the document alone keeps it stopped)
    r.do({ do: 'hold', on: true })
    r.do({ do: 'hold', on: false })
    await pass()
    expect(g?.on).toBe(false)
    await turn(false)
    expect([g?.on, g?.starts]).toEqual([true, 2])
    // (and while the browser is offline)
    window.dispatchEvent(new Event('offline'))
    await pass()
    expect([g?.on, g?.disposed]).toEqual([false, 0])
    window.dispatchEvent(new Event('online'))
    await pass()
    expect([g?.on, g?.starts]).toEqual([true, 3])
    r.close()
    reader = null
    await pass()
    seen.glances.length = seen.on.length = 0
    await opened()
    await turn(true)
    drawn()
    await pass()
    expect(seen.glances).toHaveLength(0)
    await turn(false)
    expect([seen.glances.length, seen.glances[0]?.on]).toEqual([1, true])
  })

  it('goes on from its coming where the panes were at their place before its code was in, nothing else happening after', async () => {
    // (the frames asked right after the choice come before the code does)
    const frame = requestAnimationFrame
    let now = 0
    vi.stubGlobal('requestAnimationFrame', (f: (t: number) => void) => {
      if (now-- <= 0) return frame(f)
      queueMicrotask(() => f(0))
      return 0
    })
    try {
      const r = await opened()
      choose(r, 'original')
      drawn()
      await pass()
      now = 20
      choose(r, 'bilingual')
      await pass()
      expect([seen.glances.length, seen.glances[0]?.on]).toEqual([1, true])
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('is told again as it is when the right’s page is another: the reader scrolled from a page’s foot to its text, say, with no page come into view; not at the left’s', async () => {
    const r = await opened()
    drawn()
    await pass()
    const g = seen.glances[0]
    const words = g?.words.length ?? 0
    const page = (side: string) => {
      for (const [k, f] of seen.on) if (k === 'page') f({ side, page: 2, pages: 2 })
    }
    page('left')
    expect(g?.words.slice(words)).toEqual([])
    page('right')
    expect(g?.words.slice(words)).toEqual([true])
    choose(r, 'original')
    await pass()
    page('right')
    expect([g?.on, g?.words.at(-1)]).toEqual([false, false])
  })

  it('is taken off where the reader closes', async () => {
    const r = await opened()
    drawn()
    await pass()
    r.close()
    reader = null
    await pass()
    expect(seen.glances[0]?.disposed).toBe(1)
  })
})

describe('the served faces, the visit’s own: made by the first that asks, the glance or the layer’s code, let go once as the reader closes', () => {
  const READY = (rev: number) =>
    paperDoc({
      rev,
      prepare: prepareOf({ state: 'done' }),
      layer: layerOf({ catalog: { path: 'c', sha256: 'a'.repeat(64), bytes: 1 } }),
    })
  const HIGHLIGHT = '../src/compose/highlight.ts'
  const begun = async (doc: Doc = COLD) => {
    const r = await opened(true, doc, undefined, null)
    drawn()
    await pass()
    return r
  }
  const shut = async (r: Reader) => {
    r.close()
    r.close()
    reader = null
    await pass()
  }

  it('the glance alone, no code ever asked', async () => {
    const r = await begun()
    expect(['at.codeAsked' in r.probe(), seen.glances.length, seen.faces]).toEqual([false, 1, [0]])
    await shut(r)
    expect(seen.faces).toEqual([1])
  })

  it('the glance, then the layer’s code, which cannot be loaded: the glance reads on in its faces', async () => {
    vi.doMock(HIGHLIGHT, () => {
      throw new Error('the network')
    })
    try {
      const r = await begun()
      told?.tell(READY(2))
      await pass()
      expect(['at.codeAsked' in r.probe(), 'at.code' in r.probe(), r.state().layer]).toMatchObject([
        true,
        false,
        { s: 'refused', why: 'broken' },
      ])
      expect([seen.glances[0]?.disposed, seen.faces]).toEqual([0, [0]])
      await shut(r)
      expect(seen.faces).toEqual([1])
    } finally {
      vi.doUnmock(HIGHLIGHT)
    }
  })

  it('the glance, then the layer’s code; and the code first, the glance after it, the paper prepared anew: one set of faces', async () => {
    const r = await begun()
    told?.tell(READY(2))
    await pass()
    expect(['at.code' in r.probe(), seen.faces]).toEqual([true, [0]])
    await shut(r)
    expect(seen.faces).toEqual([1])
    seen.glances.length = seen.on.length = seen.faces.length = 0
    const back = await begun(READY(1))
    expect(['at.code' in back.probe(), seen.glances.length, seen.faces]).toEqual([true, 0, [0]])
    told?.tell({ ...COLD, rev: 2 })
    await pass()
    expect([seen.glances.length, seen.faces]).toEqual([1, [0]])
    await shut(back)
    expect(seen.faces).toEqual([1])
  })

  it('another language asked: the glance and the faces kept', async () => {
    const r = await begun()
    r.do({ do: 'set', prefs: { target: 'fr' } })
    await pass()
    expect([seen.glances[0]?.disposed, seen.faces]).toEqual([0, [0]])
    told?.tell(READY(2))
    await pass()
    expect(['at.code' in r.probe(), seen.faces]).toEqual([true, [0]])
    await shut(r)
    expect(seen.faces).toEqual([1])
  })
})
