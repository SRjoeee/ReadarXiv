// The visit's glance as the reader wires it (reader.ts `glanceSoon`; the glance itself: glance.test.ts, its slot's cover:
// stack.test.ts): begun once the pane has drawn a page of a paper that has no layer for now, whether one comes or not, or a page of
// the layer waits for rows still to be made; what it has of each page in view told to the host with their final pages (the view's
// `pages`); told of another language and other settings, and taken off as the reader closes alone; out of sight whatever puts it there
// (the reader looks at the original, a rule holds it, before a page of the glance is drawn or after), it asks nothing, and it goes on as
// it is seen again. PDF.js, the panes, the original's source, the glance's module and what it is given stood in for.
import { createHash } from 'node:crypto'
import { readdirSync, readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { type PaperDoc as Doc, type Head, read, write } from '@readarxiv/format'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { INITIAL } from '../src/chrome/model.ts'
import { heldOf } from '../src/chrome/status.ts'
import type { Page } from '../src/compose/page.ts'
import { ATTRIBUTE, decidedFor, renderingOf } from '../src/compose/text-rendering.ts'
import { DEFAULTS } from '../src/prefs.ts'
import type { PageHas, Reader } from '../src/reader.ts'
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
        scrolledAt(): number
        served: { faces: object }
        paints(make: (o: object) => object): void
        note?(step: string): void
        changed?(): void
        may(n: number): boolean
        final(): boolean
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
    /** what the glance has of each page (none said: none) */
    has: new Map<number, PageHas>(),
    /** how often the glance's code does not come before it does */
    codeless: 0,
    /** the displays the panes were given, and each going on and stopping of a glance, in the order they came */
    order: [] as string[],
    /** the pages of the layer that wait for rows, as the composer says it, and who it tells so */
    waits: new Set<number>(),
    /** the pages of the layer that came to nothing, as the composer says it, and who it tells so */
    settled: new Set<number>(),
    waiting: [] as ((e: { n: number }) => void)[],
    settling: [] as ((e: { n: number }) => void)[],
    /** the pages of the layer as the composer laid them, by their members' states */
    laid: new Map<number, string[]>(),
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
          if (name === 'pages') return Math.max(0, ...seen.slots.keys())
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
    if (seen.codeless-- > 0) throw new Error('the network')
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
      has: (n: number) => seen.has.get(n) ?? 'none',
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
        if (k === 'settled') seen.settling.push(f)
        return c.on(k as never, f)
      }) as typeof c.on
      return {
        ...c,
        on,
        waits: (n: number) => seen.waits.has(n),
        settled: (n: number) => seen.settled.has(n),
        page: (n: number) => pageOf(n),
      }
    },
  }
})
const { openReader } = await import('../src/reader.ts')
/** page n as the composer laid it (seen.laid), or null */
function pageOf(n: number): Page | null {
  const members = seen.laid
    .get(n)
    ?.map((state, ord) => ({ ord, page: n, state, off: Number(state === 'laid'), lines: [] }))
  return members ? ({ page: n, wait: { rows: [], faces: [] }, members, links: [] } as unknown as Page) : null
}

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
 *  answered, but the open of a paper whose prepare fails, which answers so. `refused`: the paper is not opened yet, and its open is
 *  refused so */
function server(refused?: object, doc: Doc = COLD) {
  const streams: ReadableStreamDefaultController<Uint8Array>[] = []
  let failed: Doc | null = null
  const opens: (() => void)[] = []
  return {
    fetch: async (url: string): Promise<Response> =>
      url === '/api/v2/open'
        ? refused
          ? new Response(JSON.stringify({ refused, doc, follow: null }))
          : new Promise((f) => {
              opens.push(() => f(new Response(JSON.stringify({ doc: failed, follow: null }))))
              if (failed) for (const answer of opens.splice(0)) answer()
            })
        : url.startsWith('/api/v2/papers/')
          ? refused
            ? new Response(JSON.stringify({ error: 'not-opened' }), { status: 404 })
            : new Response(new ReadableStream<Uint8Array>({ start: (c) => void streams.push(c) }), {
                headers: { 'content-type': 'text/event-stream' },
              })
          : heads.has(url.split('?')[0] as string)
            ? (slow.get(url) ?? Promise.resolve()).then(
                () => new Response(heads.get(url.split('?')[0] as string)?.slice()),
              )
            : new Promise(() => {}),
    tell: (d: Doc) => {
      failed = d.prepare.state === 'failed' ? d : null
      if (failed) for (const answer of opens.splice(0)) answer()
      streams.at(-1)?.enqueue(new TextEncoder().encode(`data: ${JSON.stringify(d)}\n\n`))
    },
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
  seen.has.clear()
  seen.codeless = 0
  seen.waits.clear()
  seen.settled.clear()
  seen.waiting.length = seen.settling.length = 0
  seen.laid.clear()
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
 *  gives one; `engine` the host's typesetter (null: the reader's own, its code with the served faces); `refused` as `server`'s */
async function opened(
  glance = true,
  doc: Doc = COLD,
  root = document.createElement('div'),
  engine: object | null = {},
  refused?: object,
) {
  const s = server(refused, doc)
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
/** a page of the right's in view, or out of it: what it shows, and what lies over it */
const stands = async (r: Reader, n: number, showing = 'original', covering: string | null = null, out = false) => {
  seen.slots.set(n, { showing, covering, out })
  for (const [k, f] of seen.on) if (k === 'right shown') f({ n, key: covering ?? showing })
  for (const [k, f] of seen.on) if (k === 'right view') f({ n, on: !out })
  await pass()
  return r.state().view.pages
}
/** page n of the layer laid by the composer, its members in these states, and told where nothing of it hides the original's */
const laid = async (n: number, ...states: string[]) => {
  seen.laid.set(n, states)
  if (!states.includes('laid')) {
    seen.settled.add(n)
    for (const f of seen.settling) f({ n })
  }
  await pass()
}

describe('the visit’s glance, as the reader begins it, tells it and takes it off', () => {
  it('is begun once, when the pane has drawn a page of a paper still being prepared, and never where the host gives none', async () => {
    const r = await opened()
    expect(seen.glances).toHaveLength(0)
    drawn()
    await pass()
    expect(seen.glances).toHaveLength(1)
    expect(seen.glances[0]?.on).toBe(true)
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
        await opened()
        drawn()
        await pass()
        expect(seen.glances).toHaveLength(begun)
      } finally {
        vi.unstubAllGlobals()
      }
    },
  )

  it('is begun for a paper our server has no layer of, whatever becomes of one: its prepare failed, or its open refused at a limit', async () => {
    const failed = await opened(true, paperDoc({ prepare: prepareOf({ state: 'failed', why: 'no-source' }) }))
    drawn()
    await pass()
    expect([seen.glances.length, seen.glances[0]?.on, seen.glances[0]?.deps.may(1)]).toEqual([1, true, true])
    // (nothing of our server's comes, and nothing is refused of what the reader reads)
    expect([failed.state().comes, failed.state().layer, failed.state().view.display]).toEqual([
      null,
      { s: 'none' },
      'bilingual',
    ])
    expect(seen.glances[0]?.deps.final()).toBe(false)
    failed.close()
    reader = null
    await pass()
    seen.glances.length = seen.on.length = 0
    const hour = { retryAt: Date.now() + 3_600_000, retryAfterMs: 3_600_000, retryAfterS: 3600 }
    const none = paperDoc({ prepare: prepareOf({ state: 'none' }) })
    const limit = await opened(true, none, undefined, {}, { why: 'quota', ...hour })
    drawn()
    await pass()
    expect([seen.glances.length, seen.glances[0]?.on, seen.glances[0]?.deps.may(1)]).toEqual([1, true, true])
    expect(limit.state().comes).toBeGreaterThan(Date.now() + 3_500_000)
    expect(seen.glances[0]?.deps.final()).toBe(true)
    expect(limit.state().view.display).toBe('bilingual')
  })

  it('whose code does not come is asked for again, a second on and two after it; the third time the reader is told, whose retry loads the page again', async () => {
    const failed = paperDoc({ prepare: prepareOf({ state: 'failed', why: 'no-source' }) })
    seen.codeless = 2
    const r = await opened(true, failed)
    seen.slots.set(1, { showing: 'original', covering: null })
    drawn()
    await pass()
    expect([seen.glances.length, r.state().view.pages, r.state().comes]).toEqual([0, ['soon'], null])
    await pass(1000)
    expect(seen.glances).toHaveLength(0)
    await pass(2000)
    expect([seen.glances.length, seen.glances[0]?.on, r.state().view.pages]).toEqual([1, true, ['none']])
    r.close()
    reader = null
    await pass()
    seen.glances.length = seen.on.length = 0
    seen.codeless = 3
    const never = await opened(true, failed)
    drawn()
    await pass(10_000)
    expect([seen.glances.length, never.state().view.pages, never.state().comes]).toEqual([0, ['none'], 'retry'])
    const reload = vi.spyOn(location, 'reload').mockImplementation(() => {})
    never.do({ do: 'retry' })
    expect(reload).toHaveBeenCalledTimes(1)
    reload.mockRestore()
  })

  it('tells what the glance has of each page in view, as the glance says it is another; its final page, or what stays in its place, over it', async () => {
    const r = await opened()
    for (const n of [1, 2, 3]) seen.slots.set(n, { showing: 'original', covering: null, out: n === 3 })
    drawn()
    await pass()
    const g = seen.glances[0]
    const tells = async (...has: PageHas[]) => {
      for (const [i, x] of has.entries()) seen.has.set(i + 1, x)
      g?.deps.changed?.()
      await pass()
      return r.state().view.pages
    }
    for (const has of [
      ['soon', 'soon'],
      ['quick', 'soon'],
      ['quick', 'kept'],
      [1_900_000_000_000, 'scan'],
    ] as PageHas[][])
      expect(await tells(...has, 'soon')).toEqual(has)
    seen.slots.set(1, { showing: 'laid:de:5', covering: null })
    expect(await tells('quick', 'quick')).toEqual(['final', 'quick'])
    // (a host that gives none has none of any)
    r.close()
    reader = null
    await pass()
    seen.slots.set(1, { showing: 'original', covering: null })
    expect((await opened(false)).state().view.pages).toEqual(['none', 'none'])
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

  it('says why a visit has none, once the original’s first page is drawn: its reader looks at the original, and nothing where the host gives no glance', async () => {
    const hidden = async (glance: boolean) => {
      const r = await opened(glance)
      choose(r, 'original')
      await pass()
      drawn()
      await pass()
      expect(seen.glances).toHaveLength(0)
      return Object.keys(r.probe()).filter((k) => k.startsWith('at.glance'))
    }
    expect(await hidden(true)).toEqual(['at.glance.none.hidden'])
    reader?.close()
    reader = null
    await pass()
    seen.on.length = 0
    expect(await hidden(false)).toEqual([])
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

  it('is the visit’s through another opening of the original (its file proved another), which it stands over again; none of it where the original is not to be had', async () => {
    const r = await opened()
    seen.slots.set(1, { showing: 'original', covering: 'glance:de:1;' })
    seen.has.set(1, 'quick')
    drawn()
    await pass()
    expect([r.state().original.s, r.state().view.pages]).toEqual(['open', ['quick']])
    let open = () => {}
    seen.gate = new Promise<void>((f) => {
      open = f
    })
    seen.refused.at(-1)?.({ kind: 'digest' })
    await pass()
    expect(r.state().original.s).toBe('opening')
    open()
    await pass()
    expect([r.state().original.s, seen.glances[0]?.disposed, seen.glances.length]).toEqual(['open', 0, 1])
    seen.refused.at(-1)?.({ kind: 'missing' })
    await pass()
    expect(r.state().original.s).toBe('failed')
  })

  it('is the visit’s in whatever language its reader asks: told of another and in it from then', async () => {
    const r = await opened()
    drawn()
    await pass()
    const g = seen.glances[0]
    expect(g?.deps.lang()).toBe('de')
    const words = g?.settings ?? 0
    r.do({ do: 'set', prefs: { target: 'fr' } })
    await pass()
    expect([g?.deps.lang(), (g?.settings ?? 0) > words, g?.on, g?.disposed]).toEqual(['fr', true, true, 0])
    drawn()
    await pass()
    expect(seen.glances).toHaveLength(1)
  })

  /** the display the reader chooses */
  const choose = (r: Reader, display: 'original' | 'translation' | 'bilingual') =>
    r.do({ do: 'set', prefs: { display } })

  it('tells the final page of each page in view by the picture it shows: of the language asked for alone, and of none out of view, near or not', async () => {
    const r = await opened()
    expect(r.state().view.pages).toEqual([])
    expect(await stands(r, 1, 'original')).toEqual(['none'])
    // (the page after it laid first, its top under the view's foot; scrolled to, the two in view)
    expect(await stands(r, 2, 'laid:de:4', null, true)).toEqual(['none'])
    seen.slots.set(2, { showing: 'laid:de:4', covering: null })
    for (const [k, f] of seen.on) if (k === 'right view') f({ n: 2, on: true })
    await pass()
    expect(r.state().view.pages).toEqual(['none', 'final'])
    expect(await stands(r, 1, 'laid:de:5')).toEqual(['final', 'final'])
    r.do({ do: 'set', prefs: { target: 'fr' } })
    await pass()
    expect(r.state().view.pages).toEqual(['none', 'none'])
    expect(await stands(r, 1, 'laid:fr:6')).toEqual(['final', 'none'])
    expect(await stands(r, 2, 'laid:fr:7')).toEqual(['final', 'final'])
  })

  it('tells the original shown alone as it stays once a page is drawn, not as it is opened', async () => {
    const r = await opened()
    choose(r, 'original')
    await pass()
    expect([r.state().original.s, r.state().view.pages]).toEqual(['open', []])
    drawn()
    await pass()
    expect(r.state().view.pages).toEqual(['kept'])
  })

  it('tells a page as it stays where all of it is to stay the original’s, and one that has no final version by what it has', async () => {
    const doc = readyDoc(2, true, false)
    if (doc.layer) doc.layer = { ...doc.layer, units: [{ path: 'u', sha256: 'b'.repeat(64), bytes: 1 }] }
    const r = await opened(false, { ...doc, targets: { de: runOf({ state: 'running' }) } })
    await until(() => r.state().layer.s === 'ready')
    await until(() => seen.waiting.length > 0)
    expect(await stands(r, 1, 'original')).toEqual(['none'])
    expect(await stands(r, 2, 'original')).toEqual(['none', 'none'])
    expect(r.state().comes).toBe('now')
    // (page 1's references, left as they are: nothing more is to come to either)
    await laid(1, 'left', 'left')
    expect([await stands(r, 1), r.state().comes]).toEqual([['final', 'none'], null])
    // (and with nothing of it to be laid)
    await laid(1, 'unfit', 'left')
    expect([await stands(r, 1), r.state().comes]).toEqual([['none', 'none'], null])
  })

  it('tells a page that has no final version by its glance alone, as in a paper with no layer: no word of one to come', async () => {
    const r = await opened(true, readyDoc(2, true, false))
    drawn()
    await until(() => r.state().layer.s === 'ready')
    await stands(r, 1, 'laid:de:4')
    expect([r.state().view.pages, r.state().comes]).toEqual([['final'], null])
    const at = Date.now() + 60_000
    for (const [has, is] of [
      ['soon', 'soon'],
      [at, at],
      ['quick', 'quick'],
      ['kept', 'kept'],
      ['scan', 'scan'],
      ['none', 'none'],
    ] as [PageHas, PageHas][]) {
      seen.has.set(2, has)
      expect([await stands(r, 2, 'original'), r.state().comes]).toEqual([['final', is], null])
    }
  })

  it('is kept where its reader looks at the original and comes back: out of sight and not taken off, the one glance there again at the return, its pages looked at anew once the pane is back on screen at its reader’s place and not before', async () => {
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
    choose(r, 'original')
    await pass()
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

  it('is told when a pane last scrolled, either of them: at each of its scrolls, and by nothing else', async () => {
    await opened()
    drawn()
    await pass()
    const at = () => seen.glances[0]?.deps.scrolledAt() ?? Number.NaN
    for (const side of ['left', 'right']) {
      const [was, from] = [at(), performance.now()]
      for (const [k, f] of seen.on) if (k === 'page') f({ side, page: 2, pages: 2 })
      expect([side, at()]).toEqual([side, was])
      for (const [k, f] of seen.on) if (k === 'scrolled') f({ side })
      expect([side, at() >= from]).toEqual([side, true])
    }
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
      const making = { ...INITIAL, made: true, phase: 'preparing' as const, preparing: { progress: null } }
      const held = (chose: boolean) => heldOf({ ...making, narrow: true, chose }, { narrow: 'shown' })
      const r = await opened()
      r.do({ do: 'hold', on: held(false) })
      drawn()
      await pass(60_000)
      expect([r.state().view.display, seen.glances.length, asks.length]).toEqual(['original', 0, 0])
      choose(r, 'translation')
      r.do({ do: 'hold', on: held(true) })
      await pass()
      expect([r.state().view.display, seen.glances.length]).toEqual(['translation', 1])
      for (const display of ['original', 'translation'] as const) {
        choose(r, display)
        await pass()
        expect(r.state().view.display).toBe(display)
      }
      expect([seen.glances.length, seen.glances[0]?.disposed]).toEqual([1, 0])
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('is out of sight and no more while the host holds the original: it stays, asks nothing, and is looked at anew as the hold ends, though it came as the glance’s code was still loading', async () => {
    for (const soon of [false, true]) {
      seen.glances.length = seen.on.length = 0
      const r = await opened()
      drawn()
      if (!soon) await pass()
      r.do({ do: 'hold', on: true })
      await pass()
      const g = seen.glances[0]
      expect([seen.glances.length, r.state().view.display, g?.on, g?.disposed]).toEqual([1, 'original', false, 0])
      const starts = g?.starts ?? 0
      r.do({ do: 'hold', on: false })
      await pass()
      expect([r.state().view.display, g?.on, g?.disposed]).toEqual(['bilingual', true, 0])
      expect([g?.starts, seen.glances.length]).toEqual([starts + 1, 1])
      r.close()
      reader = null
      await pass()
    }
  })

  it('goes on where the paper is found to have no layer to be had: the display the reader chose stands, and every page may be asked', async () => {
    const r = await opened()
    drawn()
    await pass()
    const g = seen.glances[0]
    const starts = g?.starts
    expect(g?.deps.final()).toBe(true)
    told?.tell(paperDoc({ rev: 2, prepare: prepareOf({ state: 'failed', why: 'no-source' }) }))
    await pass()
    expect(g?.deps.final()).toBe(false)
    expect([r.state().view.display, r.state().layer.s, r.state().comes]).toEqual(['bilingual', 'none', null])
    expect([g?.on, g?.starts, g?.disposed, g?.deps.may(1)]).toEqual([true, starts, 0, true])
  })

  it('may ask of no page once a layer is named, its head not read, and not before, nothing of it taken off nor stopped (a page is laid anew by other settings yet); and of each again where the layer is withdrawn and the paper prepared again', async () => {
    const r = await opened()
    drawn()
    await pass()
    const g = seen.glances[0]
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
    expect([g?.on, g?.deps.may(1), g?.disposed]).toEqual([true, false, 0])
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
    const r = await opened(true, { ...doc, targets: { de: runOf({ state: 'running', rows: [row] }) } })
    drawn()
    await stands(r, 2)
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

  /** a paper made before the visit, its layer's parts these, its reader at page 1: page 2 out of view */
  const made = async (...parts: boolean[]) => {
    const doc = readyDoc(2, ...parts)
    if (doc.layer) doc.layer = { ...doc.layer, units: [{ path: 'u', sha256: 'b'.repeat(64), bytes: 1 }] }
    const r = await opened(true, { ...doc, targets: { de: runOf({ state: 'running' }) } })
    drawn()
    await until(() => seen.settling.length > 0)
    await stands(r, 1)
    await stands(r, 2, 'original', null, true)
    return r
  }
  const may = () => seen.glances.map(({ on, deps }) => [on, ...[1, 2].map((n) => deps.may(n))])

  it.each([
    ['no part for it', [true, false], []],
    ['a part that places nothing', [true, true], [[]]],
    ['a part of which nothing could be laid', [true, true], [['unfit', 'none']]],
  ] as [string, boolean[], string[][]][])(
    'is begun for a paper made before the visit once a page with no final version (%s) is in view, and may ask of that page alone',
    async (_, parts, states) => {
      const r = await made(...parts)
      await laid(1, 'laid', 'unfit')
      for (const s of states) await laid(2, ...s)
      expect(may()).toEqual([])
      await stands(r, 2)
      expect(may()).toEqual([[true, false, true]])
    },
  )

  it('is begun where the page in view is found to have no final version as it is laid, not before', async () => {
    await made(true, true)
    expect(may()).toEqual([])
    await laid(1, 'unlocated')
    expect(may()).toEqual([[true, true, false]])
  })

  it('is not begun for a paper each page of which has its final version, a page of references its reader leaves the original’s too', async () => {
    const r = await made(true, true)
    await laid(1, 'laid', 'none')
    await laid(2, 'left', 'kept')
    await stands(r, 2)
    await pass(2000)
    expect(may()).toEqual([])
  })

  it('asks for its page again in another language, where the layer has as little of it: nothing of the one before is told as that', async () => {
    const r = await made(true, true)
    await laid(1, 'unfit')
    seen.has.set(1, 'quick')
    expect(await stands(r, 1, 'original', 'glance:de:1')).toEqual(['quick'])
    r.do({ do: 'set', prefs: { target: 'fr' } })
    seen.has.set(1, 'soon')
    await pass()
    expect([r.state().view.pages, may(), seen.glances[0]?.deps.lang()]).toEqual([['soon'], [[true, true, false]], 'fr'])
  })

  it('promises none where the slot keeps the final page of the language before, of whose picture no glance can be made: no word of one to come, until arXiv’s page is in the slot', async () => {
    const r = await made(true, true)
    await laid(1, 'laid')
    expect(await stands(r, 1, 'laid:de:4')).toEqual(['final'])
    r.do({ do: 'set', prefs: { target: 'fr' } })
    seen.has.set(1, 'soon')
    await laid(1, 'unfit')
    expect([r.state().view.pages, r.state().comes]).toEqual([['none'], null])
    expect(await stands(r, 1)).toEqual(['soon'])
  })

  it('is begun for a page of which the paper keeps its number alone, no choice of its reader’s in it', async () => {
    await made(true, true)
    await laid(1, 'kept')
    expect(may()).toEqual([[true, true, false]])
  })

  it('lets its page go where another layer has a final version of it', async () => {
    const r = await made(true, true)
    await laid(1, 'unfit')
    expect([may(), r.state().comes]).toEqual([[[true, true, false]], null])
    seen.laid.clear()
    seen.settled.clear()
    told?.tell(readyDoc(3, true, true))
    await until(() => seen.glances[0]?.deps.may(1) === false)
    await laid(1, 'laid')
    expect([may(), await stands(r, 1, 'laid:de:4')]).toEqual([[[true, false, false]], ['final']])
  })

  it('is begun as the browser is online again for the page that came to wait while it was not, its reader staying there', async () => {
    const doc = readyDoc(2, true, true)
    const units = [{ path: 'u', sha256: 'b'.repeat(64), bytes: 1 }]
    if (doc.layer) doc.layer = { ...doc.layer, units }
    const r = await opened(true, { ...doc, targets: { de: runOf({ state: 'running', rows: [] }) } })
    drawn()
    await until(() => seen.waiting.length > 0)
    await stands(r, 2)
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

describe('the paint of the reader’s selection, the visit’s own: made with the first words of ours laid on a page, let go as the reader closes', () => {
  it('is a glance’s where the paper never has a final page, with none of the layer’s code asked; one however many pages have words', async () => {
    const r = await opened(true, COLD, undefined, null)
    drawn()
    await pass(15_000)
    const paint = { again: vi.fn(), dispose: vi.fn() }
    const make = vi.fn(() => paint)
    seen.glances[0]?.deps.paints(make)
    // (one is made of what is selected then, and told of each text laid after)
    expect([make.mock.calls.length, paint.again.mock.calls.length]).toEqual([1, 0])
    seen.glances[0]?.deps.paints(make)
    expect([make.mock.calls.length, paint.again.mock.calls.length]).toEqual([1, 1])
    expect('at.codeAsked' in r.probe()).toBe(false)
    r.close()
    reader = null
    await pass()
    expect(paint.dispose.mock.calls.length).toBe(1)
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
