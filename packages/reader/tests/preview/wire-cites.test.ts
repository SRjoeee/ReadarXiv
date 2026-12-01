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
import { CITE_WAIT_MS, namesArxiv, wirePreviews } from '../../src/preview/wire.ts'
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
// address after it; [14] cites none. Above them a paragraph of the paper's text with an arXiv address of its own, and a link no
// member owns (a figure's icon, say) to [13]'s address)
const TEXT: Record<number, string> = {
  13: 'J. Ba, R. Kiros, and G. Hinton. Layer normalization of quiet rooms. arXiv:1607.06450, 2016.',
  14: 'C. Below. A reference no record ties. 2021.',
  15: 'Our rooms follow the quiet ones of arXiv:2105.00015.',
}
const idOf = (ord: number) => String(ord).padStart(64, 'e')
const units: Unit[] = [
  ...[13, 14].map(
    (ord): Unit => ({ id: idOf(ord), kind: 'reference', entry: true, content: [{ t: 'text', s: TEXT[ord]! }] }),
  ),
  { id: idOf(15), kind: 'para', content: [{ t: 'text', s: TEXT[15]! }] },
]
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
const { label: _, ...body } = member(15, 500)
const ADDRESS = 'https://arxiv.org/abs/1607.06450v2'
const OTHER = 'https://arxiv.org/abs/2001.00001'
const ELSEWHERE = 'https://arxiv.org/abs/1706.03762'
const BODY = 'https://arxiv.org/abs/2105.00015'
/** each link's box on page 3 (PDF units) */
const BOX = {
  address: [200, 618, 290, 627],
  other: [200, 598, 290, 607],
  elsewhere: [292, 618, 299, 627],
  body: [200, 498, 290, 507],
  copy: [100, 400, 190, 409],
} as const
const part3: Part = {
  format: 1,
  page: 3,
  paper: { faces: { fonts: [] } },
  flows: [[{ ...body, kind: 'para' }, member(13, 620), member(14, 600)]],
  links: [
    { box: [...BOX.address], to: { url: ADDRESS }, owner: [13, ''] },
    { box: [...BOX.other], to: { url: OTHER }, owner: [14, ''] },
    { box: [...BOX.elsewhere], to: { url: ELSEWHERE }, owner: [13, ''] },
    { box: [...BOX.body], to: { url: BODY }, owner: [15, ''] },
    { box: [...BOX.copy], to: { url: ADDRESS } },
  ],
}
/** a box of page 3 in the left page's CSS px (the stand-in's scale 1, its page 792 tall) */
const cssOf = (b: readonly number[]) => ({ left: b[0]!, top: 792 - b[3]!, width: b[2]! - b[0]!, height: b[3]! - b[1]! })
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

function setUp(o: { object?: (r: Ref) => Promise<Uint8Array>; ref?: Ref | null; address?: string } = {}) {
  // (the reference's arXiv address as the page's link and PDF.js's anchor write it, where a row writes it otherwise)
  const addressUrl = o.address ?? ADDRESS
  const part =
    addressUrl === ADDRESS
      ? part3
      : {
          ...part3,
          links: part3.links!.map((l) =>
            'url' in l.to && l.to.url === ADDRESS ? { ...l, to: { url: addressUrl } } : l,
          ),
        }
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
  // (PDF.js's own anchors of the left's page 3: the page's addresses, each over its box)
  const out = (url: string, box: readonly number[]) => {
    const layer = document.createElement('div')
    layer.className = 'annotationLayer'
    const holder = document.createElement('section')
    holder.className = 'linkAnnotation'
    const a = document.createElement('a')
    a.href = url
    holder.append(a)
    layer.append(holder)
    pages.left!.append(layer)
    const c = cssOf(box)
    vi.spyOn(a, 'getBoundingClientRect').mockReturnValue(rect(20 + c.left, 60 + c.top, c.width, c.height))
    return a
  }
  const cited = link('"cite.ba"', 700)
  const untied = link('"cite.below"', 740)
  const address = out(addressUrl, BOX.address)
  const other = out(OTHER, BOX.other)
  const elsewhere = out(ELSEWHERE, BOX.elsewhere)
  const inBody = out(BODY, BOX.body)
  const copy = out(addressUrl, BOX.copy)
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
    boxOf: (s: 'left' | 'right', n: number, b: readonly number[]) => (s === 'left' && n === 3 ? cssOf(b) : null),
    frameOf: () => null,
    on: () => () => {},
  } as unknown as Panes
  wirePreviews({
    root,
    panes,
    clock,
    composer: () => null,
    head: () => head,
    part: async (n) => (n === 3 ? part : null),
    units: () => units,
    cites,
    jump: () => {},
    open: (u) => opened.push(u),
  })
  const shown = () => root.querySelector<HTMLElement>('.axt-pv:not([data-axt-out])')
  const over = (a: Element) => a.dispatchEvent(new PointerEvent('pointerover', { bubbles: true }))
  const leave = (a: Element) => a.dispatchEvent(new PointerEvent('pointerout', { bubbles: true }))
  return { cited, untied, address, other, elsewhere, inBody, copy, shown, over, leave, pass, asked, opened, cites }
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
  it('an address whose route the address escapes previews as the rule reads it: the one reading of the address', async () => {
    // (the citation rule reads the address decoded once; so do the preview's gate and the comparison with the cite's id)
    const t = setUp({ address: 'https://arxiv.org/%61bs/1607.06450v2' })
    t.over(t.address)
    await t.pass(CITE_WAIT_MS)
    await t.pass(0)
    expect(t.shown()?.querySelector('.axt-pv-title')?.textContent).toBe('Layer Normalization of Quiet Rooms')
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
  it('a link of a reference’s address that no member owns is the page’s, not the reference’s: nothing shows', async () => {
    const t = setUp()
    t.over(t.copy)
    await t.pass(1000)
    expect(t.shown()).toBeNull()
    // (the reference's own link to the same address still shows its card)
    t.leave(t.copy)
    await t.pass(1000)
    t.over(t.address)
    await t.pass(CITE_WAIT_MS)
    await t.pass(0)
    expect(t.shown()?.querySelector('.axt-pv-title')?.textContent).toBe('Layer Normalization of Quiet Rooms')
  })
  it('an arXiv address outside the reference list asks for no citation file', async () => {
    const t = setUp()
    t.over(t.inBody)
    await t.pass(1000)
    expect(t.shown()).toBeNull()
    t.leave(t.inBody)
    await t.pass(1000)
    t.over(t.copy)
    await t.pass(1000)
    expect(t.asked).toEqual([])
    // (a citation's first entry asks it, as before)
    t.leave(t.copy)
    await t.pass(1000)
    t.over(t.cited)
    await t.pass(CITE_WAIT_MS)
    expect(t.asked).toHaveLength(1)
  })
})

describe('an arXiv address’s id, read as the cite’s', () => {
  it('an address names a cite’s id in any version, abstract or PDF', () => {
    expect(namesArxiv('https://arxiv.org/abs/1607.06450', '1607.06450')).toBe(true)
    expect(namesArxiv('https://arxiv.org/pdf/1607.06450v2.pdf', '1607.06450')).toBe(true)
    expect(namesArxiv('https://export.arxiv.org/abs/1607.06450v1/', '1607.06450')).toBe(true)
    expect(namesArxiv('https://arxiv.org/abs/1607.064501', '1607.06450')).toBe(false)
    expect(namesArxiv('https://arxiv.org/abs/1607.06450v', '1607.06450')).toBe(false)
    expect(namesArxiv('https://example.org/abs/1607.06450', '1607.06450')).toBe(false)
  })
  it('an old-style address that prints its subject class names the cite of arXiv’s form, which has none', () => {
    // (a cite's arXiv id is arXiv's form, the class dropped: `@readarxiv/engine/cite` ids.ts)
    expect(namesArxiv('https://arxiv.org/abs/math.AG/0211159', 'math/0211159')).toBe(true)
    expect(namesArxiv('https://arxiv.org/pdf/math.AG/0211159v2.pdf', 'math/0211159')).toBe(true)
    expect(namesArxiv('https://arxiv.org/abs/math/0211159v1', 'math/0211159')).toBe(true)
    expect(namesArxiv('https://arxiv.org/abs/math.AG/0211160', 'math/0211159')).toBe(false)
    expect(namesArxiv('https://arxiv.org/abs/cs.LG/0211159', 'math/0211159')).toBe(false)
  })
  it('an address’s id is read as the citation rule reads it: the address decoded once, arXiv’s grammar', () => {
    // (a slash the address escapes; an escape escaped is no id; a malformed escape names nothing)
    expect(namesArxiv('https://arxiv.org/abs/hep-th%2F9901001', 'hep-th/9901001')).toBe(true)
    expect(namesArxiv('https://arxiv.org/abs/hep-th%252F9901001', 'hep-th/9901001')).toBe(false)
    expect(namesArxiv('https://arxiv.org/abs/1607.06450%E0', '1607.06450')).toBe(false)
    // (what arXiv's scheme does not define is no id, whatever the cite: a month 13)
    expect(namesArxiv('https://arxiv.org/abs/2013.00001', '2013.00001')).toBe(false)
  })
})
