// The citation file through the reader's own wiring (preview/wire.ts, preview/cites.ts; link previews, phase 2:
// docs/PDF-READER.md §20.8): asked at the first entry on a citation of the session, never at open, once; held to its digest (a
// file whose bytes are not its digest is none); a failure forgotten and asked again at the next entry, never by a timer; parsed
// once, a card's entry found by its unit in a map. A card waits for the file at most CITE_WAIT_MS from the pointer's entry once
// its reference's part is in hand, then shows the reference's own text, and a card that stands is never swapped; the next show
// uses the file. And an arXiv address in the reference list: the card of the cite of its reference where the id
// is that cite's, its click untouched; nothing for another id or a reference with no cite.
// Over stand-ins: two panes of one page each, the reader's clock run by hand, a bibliography's part on page 3.
import type { Head, Part, Placed, Target, Unit } from '@readarxiv/format'
import { type Cite, type Cites, writeCites } from '@readarxiv/format/cites'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { Panes } from '../../src/panes/panes.ts'
import { citesFileOf } from '../../src/preview/cites.ts'
import { CITE_WAIT_MS, wirePreviews } from '../../src/preview/wire.ts'
import type { Ref } from '../../src/session/machine.ts'
import type { Clock } from '../../src/stack/clock.ts'

function testClock() {
  let now = 0,
    next = 1
  const due = new Map<number, { at: number; f: () => void }>()
  const clock: Clock = {
    now: () => now,
    later: (f, ms) => {
      const id = next++
      due.set(id, { at: now + ms, f })
      return id
    },
    clear: (id) => void due.delete(id),
    frame: (f) => {
      const id = next++
      due.set(id, { at: now, f })
      return id
    },
    cancel: (id) => void due.delete(id),
  }
  const pass = async (ms: number) => {
    for (let i = 0; i < 6; i++) await Promise.resolve()
    now += ms
    for (const [id, t] of [...due].sort((a, b) => a[1].at - b[1].at))
      if (t.at <= now && due.has(id)) {
        due.delete(id)
        t.f()
      }
    for (let i = 0; i < 6; i++) await Promise.resolve()
  }
  return { clock, pass }
}
const rect = (left: number, top: number, width: number, height: number): DOMRect =>
  ({
    left,
    top,
    width,
    height,
    right: left + width,
    bottom: top + height,
    x: left,
    y: top,
    toJSON: () => ({}),
  }) as DOMRect

// (a reference list of two entries on page 3: [13] cites a paper of arXiv id 1607.06450, its address printed and another paper's
// address after it; [14] cites none)
const TEXT: Record<number, string> = {
  13: 'J. Ba, R. Kiros, and G. Hinton. Layer normalization of quiet rooms. arXiv:1607.06450, 2016.',
  14: 'C. Below. A reference no record ties. 2021.',
}
const idOf = (ord: number) => String(ord).padStart(64, 'e')
const units: Unit[] = [13, 14].map((ord) => ({
  id: idOf(ord),
  kind: 'reference',
  entry: true,
  content: [{ t: 'text', s: TEXT[ord]! }],
}))
const member = (ord: number, base: number): Placed => ({
  ord,
  kind: 'reference',
  text: idOf(ord),
  lead: 12,
  style: { role: 'serif', size: 9 },
  align: 'j',
  lines: [[3, 0, 72, 300, base, base + 7, base - 2, 72, 300, 0, 9]],
  room: { below: 2, next: 12 },
  label: {
    kind: 'number',
    ink: [3, 60, base - 2, 70, base + 7, base],
    style: { role: 'serif', size: 9 },
    num: [`[${ord}]`, [3, 60, base - 2, 70, base + 7, base]],
  },
})
const ADDRESS = 'https://arxiv.org/abs/1607.06450v2'
const OTHER = 'https://arxiv.org/abs/2001.00001'
const ELSEWHERE = 'https://arxiv.org/abs/1706.03762'
const part3: Part = {
  format: 1,
  page: 3,
  paper: { faces: { fonts: [] } },
  flows: [[member(13, 620), member(14, 600)]],
  links: [
    { box: [200, 618, 290, 627], to: { url: ADDRESS }, owner: [13, ''] },
    { box: [200, 598, 290, 607], to: { url: OTHER }, owner: [14, ''] },
    { box: [292, 618, 299, 627], to: { url: ELSEWHERE }, owner: [13, ''] },
  ],
}
const CITED: Target = ['"cite.ba"', 'reference', 3, 13, [72, 618, 300, 627]]
const UNTIED: Target = ['"cite.below"', 'reference', 3, 14, [72, 598, 300, 607]]
const head = { targets: [CITED, UNTIED] } as unknown as Head

const TIED: Cite = {
  unit: idOf(13),
  title: 'Layer Normalization of Quiet Rooms',
  authors: ['Ba', 'Kiros', 'Hinton'],
  count: 3,
  year: 2016,
  arxiv: '1607.06450',
  doi: null,
  abstract: 'An abstract of our own.',
  from: ['s2', 's2', 's2', 's2'],
  by: 'id',
}
const fileOf = (cites: Cite[]): Cites => ({
  format: 1,
  paper: '2600.00001v1',
  asked: { s2: 1, arxiv: null },
  rule: '1.00000000',
  cites,
})
const FILE = writeCites(fileOf([TIED]))
const refOf = (f: { bytes: Uint8Array; digest: string }): Ref => ({
  path: `p/2600_00001v1/x/${f.digest}`,
  sha256: f.digest,
  bytes: f.bytes.length,
})

function setUp(o: { object?: (r: Ref) => Promise<Uint8Array>; ref?: Ref | null } = {}) {
  const root = document.createElement('div')
  document.body.append(root)
  const containers = { left: document.createElement('div'), right: document.createElement('div') }
  const pages: Record<string, HTMLElement> = {}
  for (const side of ['left', 'right'] as const) {
    const page = document.createElement('div')
    page.className = 'page'
    page.dataset.pageNumber = side === 'left' ? '3' : '1'
    pages[side] = page
    containers[side].append(page)
    root.append(containers[side])
    vi.spyOn(containers[side], 'getBoundingClientRect').mockReturnValue(rect(side === 'left' ? 0 : 640, 44, 640, 856))
    vi.spyOn(page, 'getBoundingClientRect').mockReturnValue(rect(side === 'left' ? 20 : 660, 60, 600, 800))
  }
  const link = (dest: string, left: number) => {
    const a = document.createElement('a')
    a.className = 'axt-link'
    a.setAttribute('href', `#${encodeURIComponent(dest)}`)
    pages.right!.append(a)
    vi.spyOn(a, 'getBoundingClientRect').mockReturnValue(rect(left, 200, 20, 12))
    return a
  }
  // (PDF.js's own anchors of the left's page 3: the reference list's printed addresses, over their boxes)
  const out = (url: string, top: number) => {
    const layer = document.createElement('div')
    layer.className = 'annotationLayer'
    const holder = document.createElement('section')
    holder.className = 'linkAnnotation'
    const a = document.createElement('a')
    a.href = url
    holder.append(a)
    layer.append(holder)
    pages.left!.append(layer)
    vi.spyOn(a, 'getBoundingClientRect').mockReturnValue(rect(300, top, 90, 9))
    return a
  }
  const cited = link('"cite.ba"', 700)
  const untied = link('"cite.below"', 740)
  const address = out(ADDRESS, 300)
  const other = out(OTHER, 320)
  const elsewhere = out(ELSEWHERE, 340)
  const { clock, pass } = testClock()
  const asked: string[] = []
  const object =
    o.object ??
    (async (r: Ref) => {
      if (r.sha256 !== FILE.digest) throw new Error('none')
      return FILE.bytes
    })
  const cites = citesFileOf({
    ref: () => (o.ref === undefined ? refOf(FILE) : o.ref),
    object: (r) => {
      asked.push(r.path)
      return object(r)
    },
  })
  const opened: string[] = []
  const panes = {
    display: 'both',
    doc: null,
    containerOf: (s: 'left' | 'right') => containers[s],
    pageElement: (s: 'left' | 'right', n: number) =>
      s === 'left' && n === 3 ? pages.left! : s === 'right' && n === 1 ? pages.right! : null,
    boxOf: () => null,
    frameOf: () => null,
    on: () => () => {},
  } as unknown as Panes
  wirePreviews({
    root,
    panes,
    clock,
    composer: () => null,
    head: () => head,
    part: async (n) => (n === 3 ? part3 : null),
    units: () => units,
    cites,
    jump: () => {},
    open: (u) => opened.push(u),
  })
  const shown = () => root.querySelector<HTMLElement>('.axt-pv:not([data-axt-out])')
  const over = (a: Element) => a.dispatchEvent(new PointerEvent('pointerover', { bubbles: true }))
  const leave = (a: Element) => a.dispatchEvent(new PointerEvent('pointerout', { bubbles: true }))
  return { cited, untied, address, other, elsewhere, shown, over, leave, pass, asked, opened, cites }
}

afterEach(() => {
  document.body.innerHTML = ''
  vi.restoreAllMocks()
})

describe('the citation file, once a session', () => {
  it('the file is asked at the first entry on a citation and not at open', async () => {
    const t = setUp()
    await t.pass(1000)
    expect(t.asked).toEqual([])
    t.over(t.cited)
    await t.pass(280)
    await t.pass(0)
    expect(t.asked).toHaveLength(1)
    expect(t.shown()?.querySelector('.axt-pv-title')?.textContent).toBe('Layer Normalization of Quiet Rooms')
    for (let i = 0; i < 20; i++) {
      t.leave(i % 2 ? t.untied : t.cited)
      await t.pass(300)
      t.over(i % 2 ? t.cited : t.untied)
      await t.pass(300)
    }
    expect(t.asked).toHaveLength(1)
  })
  it('a reference the file holds no entry for is phase 1’s card', async () => {
    const t = setUp()
    t.over(t.untied)
    await t.pass(280)
    await t.pass(0)
    expect(t.shown()?.querySelector('.axt-pv-ref')?.textContent).toBe(TEXT[14])
    expect(t.shown()?.querySelector('.axt-pv-title')).toBeNull()
  })
  it('a document that names no file asks nothing and shows phase 1’s card at the dwell', async () => {
    const t = setUp({ ref: null })
    t.over(t.cited)
    await t.pass(280)
    await t.pass(0)
    expect(t.asked).toEqual([])
    expect(t.shown()?.querySelector('.axt-pv-ref')?.textContent).toBe(TEXT[13])
  })
  it('a file whose digest is wrong is no file', async () => {
    const other = writeCites(fileOf([{ ...TIED, title: 'Another Title of Ours' }]))
    const t = setUp({ object: async () => other.bytes })
    t.over(t.cited)
    await t.pass(CITE_WAIT_MS)
    await t.pass(0)
    expect(t.shown()?.querySelector('.axt-pv-ref')?.textContent).toBe(TEXT[13])
    expect(t.shown()?.textContent).not.toContain('Another Title')
  })
  it('a failed file is asked again at the next first entry, not before', async () => {
    let fail = true
    const t = setUp({
      object: async () => {
        if (fail) throw new Error('offline')
        return FILE.bytes
      },
    })
    t.over(t.cited)
    await t.pass(280)
    await t.pass(0)
    expect(t.asked).toHaveLength(1)
    expect(t.shown()?.querySelector('.axt-pv-ref')).not.toBeNull()
    await t.pass(60_000)
    expect(t.asked).toHaveLength(1)
    fail = false
    t.leave(t.cited)
    await t.pass(1000)
    t.over(t.cited)
    await t.pass(280)
    await t.pass(0)
    expect(t.asked).toHaveLength(2)
    expect(t.shown()?.querySelector('.axt-pv-title')).not.toBeNull()
  })
  it('the file is parsed once and a card finds its entry by unit in a map', async () => {
    const many = Array.from({ length: 600 }, (_, i) => ({ ...TIED, unit: i.toString(16).padStart(64, '0') }))
    const f = writeCites(fileOf(many))
    const parse = vi.spyOn(JSON, 'parse')
    const cites = citesFileOf({ ref: () => refOf(f), object: async () => f.bytes })
    const a = await cites()
    const parsed = parse.mock.calls.length
    expect(a?.size).toBe(600)
    for (let i = 0; i < 10; i++) expect(await cites()).toBe(a)
    expect(a?.get((599).toString(16).padStart(64, '0'))?.title).toBe(TIED.title)
    expect(parse.mock.calls.length).toBe(parsed)
    // (a new file named: the old map let go, the new one read)
    const g = writeCites(fileOf([TIED]))
    let now = f
    const moved = citesFileOf({
      ref: () => refOf(now),
      object: async (r) => (r.sha256 === f.digest ? f.bytes : g.bytes),
    })
    expect((await moved())?.size).toBe(600)
    now = g
    expect((await moved())?.size).toBe(1)
  })
  it('the card waits for the file at most CITE_WAIT_MS after the part, then shows the reference’s text, and never swaps', async () => {
    let give: (b: Uint8Array) => void = () => {}
    const t = setUp({ object: () => new Promise<Uint8Array>((y) => (give = y)) })
    t.over(t.cited)
    await t.pass(280)
    // (the dwell passed, the file not in hand: nothing yet, the card waits)
    expect(t.shown()).toBeNull()
    await t.pass(CITE_WAIT_MS - 280)
    await t.pass(0)
    expect(t.shown()?.querySelector('.axt-pv-ref')?.textContent).toBe(TEXT[13])
    const card = t.shown()
    give(FILE.bytes)
    await t.pass(0)
    await t.pass(0)
    expect(t.shown()).toBe(card)
    expect(t.shown()?.querySelector('.axt-pv-title')).toBeNull()
    // (the next show of that link uses the file)
    t.leave(t.cited)
    await t.pass(1000)
    t.over(t.cited)
    await t.pass(280)
    await t.pass(0)
    expect(t.shown()?.querySelector('.axt-pv-title')?.textContent).toBe('Layer Normalization of Quiet Rooms')
    expect(t.asked).toHaveLength(1)
  })
  it('a file in hand within the wait is shown at the dwell', async () => {
    let give: (b: Uint8Array) => void = () => {}
    const t = setUp({ object: () => new Promise<Uint8Array>((y) => (give = y)) })
    t.over(t.cited)
    await t.pass(200)
    give(FILE.bytes)
    await t.pass(80)
    await t.pass(0)
    expect(t.shown()?.querySelector('.axt-pv-title')).not.toBeNull()
  })
})

describe('an arXiv address in the reference list', () => {
  it('an arXiv abstract address in a reference whose cite has that id shows the cite’s card, and its click still opens the address', async () => {
    const t = setUp()
    t.over(t.address)
    await t.pass(CITE_WAIT_MS)
    await t.pass(0)
    expect(t.shown()?.querySelector('.axt-pv-title')?.textContent).toBe('Layer Normalization of Quiet Rooms')
    const click = new MouseEvent('click', { bubbles: true, cancelable: true })
    t.address.dispatchEvent(click)
    expect(click.defaultPrevented).toBe(false)
  })
  it('an address whose id differs from the reference’s cite, or a reference with no cite, shows nothing', async () => {
    const t = setUp()
    // (another paper's address in the reference whose cite is 1607.06450)
    t.over(t.elsewhere)
    await t.pass(1000)
    expect(t.shown()).toBeNull()
    // (a reference with no cite)
    t.leave(t.elsewhere)
    await t.pass(1000)
    t.over(t.other)
    await t.pass(1000)
    expect(t.shown()).toBeNull()
    // (no file: its reference has no cite)
    const wrong = setUp({ ref: null })
    wrong.over(wrong.address)
    await wrong.pass(1000)
    expect(wrong.shown()).toBeNull()
  })
})
