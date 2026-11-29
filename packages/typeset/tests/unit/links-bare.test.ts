// Page.links over hand-made parts as the engine states them (Part.links: an annotation's owner, the member that owns most of the
// glyphs under it, within it the element that does, else its text; Link.text, the characters of the glyphs under it):
// - a link over a bare word of a member's text (no element owns its glyphs, no link group of the member names it: an
//   annotation the PDF holds that no command of the source writes, as arXiv's over an `arXiv:<id>` set in a bibliography's
//   `{\em ...}`), moved over its own characters where they stand in the member's drawn text exactly once, as whole words;
//   dropped where they stand nowhere or more than once (docs/PDF-READER.md §11.9);
// - a link over an `\href` group whose content is elements drawn as crops (a journal's volume and pages, numbers set in the
//   original's ink) laid over the group's drawing.
import type { Link, OutPiece, Part, Placed, Row } from '@readarxiv/format'
import { describe, expect, it } from 'vitest'
import { layPage } from '../../src/lay/entry.ts'
import type { LinkFate } from '../../src/lay/links.ts'
import { rulesFor } from '../../src/rules-for.ts'
import type { Metrics, Page, Rows } from '../../src/types.ts'

const metrics: Metrics = {
  ready: () => true,
  advance: (_f, size, t) => (size * [...t].length) / 2,
  ink: () => [0.7, 0.2, 0],
}
const rules = rulesFor('de')
const id = 'b'.repeat(64)
const member = (o: Partial<Placed> = {}): Placed => ({
  ord: 0,
  kind: 'reference',
  text: id,
  lead: 12,
  style: { role: 'serif', size: 10, design: 'NimbusRomNo9L-Regu' },
  align: 'j',
  lines: [
    [1, 0, 72, 300, 700, 707, 698, 72, 300, 0, 10],
    [1, 0, 72, 300, 688, 695, 686, 72, 300, 0, 10],
    [1, 0, 72, 200, 676, 683, 674, 72, 300, 0, 10],
  ],
  room: { below: 20, next: 24 },
  ...o,
})
const part = (m: Placed, links: Link[]): Part => ({
  format: 1,
  page: 1,
  paper: { faces: { fonts: [['NimbusRomNo9L-Regu', 100]] } },
  flows: [[m]],
  links,
})
const rowsOf = (content: OutPiece[]): Rows => {
  const r: Row = { id, ok: true, by: 'test', content }
  return { get: (k) => (k === id ? r : undefined), done: true }
}
/** an annotation over a bare word of the member's text, as the engine states one (owner its text, its own characters) */
const bare = (text: string, url: string, box: [number, number, number, number] = [150, 685, 230, 696]): Link => ({
  box,
  to: { url },
  owner: [0, ''],
  text,
})
const ARXIV = 'http://arxiv.org/abs/2600.00011'
/** a bibliography entry's translation, its identifier in its emphasis group (`{\em ...}`, a style group, no link) */
const entry = (em: string): OutPiece[] => [
  { t: 'text', s: 'Ann Lee und Bo Kim. Neuronale Übersetzung in linearer Zeit. ' },
  { t: 'span', id: '3', content: [{ t: 'text', s: em }] },
  { t: 'text', s: ', 2017.' },
]
const lay = (m: Placed, links: Link[], content: OutPiece[], r = rules) => {
  const fates: LinkFate[] = []
  const p = layPage(part(m, links), rowsOf(content), r, metrics, { linkFates: fates })
  return { p, fates }
}
/** each drawn link's target with the drawn characters whose middles are under it (half a size each, as `metrics` sets) */
const under = (p: Page) => {
  const laid = p.members[0]!
  const f = laid.fit!.size
  const chars = laid.lines.flatMap(([y, , , it]) =>
    it.flatMap((x) => ('face' in x ? [...x.s].map((ch, j) => ({ ch, y, x: x.x + (j + 0.5) * 0.5 * f })) : [])),
  )
  return p.links.map(([b, to]) => [
    'url' in to ? to.url : to.dest,
    chars
      .filter((c) => c.x > b[0] && c.x < b[2] && c.y > b[1] && c.y < b[3])
      .map((c) => c.ch)
      .join('')
      .trim(),
  ])
}
const em = member({ spans: [['3', { cmd: 'em' }]] })

describe('a link over a bare word of the member’s text, moved with its own characters (PDF-READER §11.9)', () => {
  it('is laid over its own characters where they stand in the drawn text once, as whole words', () => {
    const { p, fates } = lay(em, [bare('arXiv:2600.00011', ARXIV)], entry(' arXiv-Vorabdruck arXiv:2600.00011'))
    expect(p.members[0]!.state).toBe('laid')
    expect(fates).toEqual(['text'])
    expect(under(p)).toEqual([[ARXIV, 'arXiv:2600.00011']])
    // (its own annotation's border carried, the member named)
    expect(p.links[0]![2]).toBe(0)
  })
  it('is dropped where its characters stand twice in the drawn text (which one is its own is not known)', () => {
    const { p, fates } = lay(em, [bare('arXiv:2600.00011', ARXIV)], entry(' arXiv:2600.00011, auch arXiv:2600.00011'))
    expect([fates, p.links]).toEqual([['unmatched'], []])
  })
  it('is dropped where its characters stand nowhere in the drawn text (the translation wrote them otherwise)', () => {
    const { p, fates } = lay(em, [bare('arXiv:2600.00011', ARXIV)], entry(' ein Vorabdruck'))
    expect([fates, p.links]).toEqual([['unmatched'], []])
  })
  it('is dropped where its characters stand only inside a longer word (whole words: placeText’s bounds)', () => {
    const { p, fates } = lay(em, [bare('arXiv:2600.0001', ARXIV)], entry(' arXiv:2600.00011'))
    expect([fates, p.links]).toEqual([['unmatched'], []])
  })
  it('is dropped where the drawn text holds its letters and digits only with other punctuation (2.1 is not the 21 of 3.21)', () => {
    // (the search compares letters and digits; over the member's whole text the characters found must be its own, in order)
    const link = bare('2.1', 'https://example.org/theorem-2.1', [150, 685, 170, 696])
    const { p, fates } = lay(member(), [link], [{ t: 'text', s: 'Wie Satz 3.21 zeigt, folgt es daraus.' }])
    expect([fates, p.links]).toEqual([['unmatched'], []])
    const ok = lay(member(), [link], [{ t: 'text', s: 'Wie Satz 2.1 zeigt, folgt es daraus.' }])
    expect(ok.fates).toEqual(['text'])
    expect(under(ok.p)).toEqual([['https://example.org/theorem-2.1', '2.1']])
  })
  it('lays two links of one entry each over its own characters, in whichever order the translation sets them', () => {
    const other = 'http://arxiv.org/abs/2600.00022'
    const { p, fates } = lay(
      em,
      [bare('arXiv:2600.00011', ARXIV, [150, 685, 230, 696]), bare('arXiv:2600.00022', other, [72, 673, 150, 684])],
      entry(' arXiv:2600.00022 und arXiv:2600.00011'),
    )
    expect(fates).toEqual(['text', 'text'])
    expect(under(p).sort()).toEqual(
      [
        [ARXIV, 'arXiv:2600.00011'],
        [other, 'arXiv:2600.00022'],
      ].sort(),
    )
  })
  it('places neither of two links whose characters are the same text', () => {
    const { p, fates } = lay(
      em,
      [
        bare('arXiv:2600.00011', ARXIV, [150, 685, 230, 696]),
        bare('arXiv:2600.00011', 'https://example.org/mirror', [72, 673, 150, 684]),
      ],
      entry(' arXiv:2600.00011'),
    )
    expect([fates, p.links]).toEqual([['unmatched', 'unmatched'], []])
  })
  it('lays a link over an author’s name where the names are translated, and keeps it at its box where they are not', () => {
    // (a class's ORCID link over each name of the author block: the glyphs' characters with no space between them)
    const orcid = 'https://orcid.org/0000-0000-0000-0000'
    const author = member({ kind: 'author', lines: [[1, 0, 72, 140, 700, 707, 698, 72, 300, 0, 10]] })
    const link = bare('AnnLee', orcid, [72, 697, 110, 708])
    const on = lay(author, [link], [{ t: 'text', s: 'Ann Lee' }], rulesFor('de', { leave: [] }))
    expect(on.fates).toEqual(['text'])
    expect(under(on.p)).toEqual([[orcid, 'Ann Lee']])
    const off = lay(author, [link], [{ t: 'text', s: 'Ann Lee' }], rulesFor('de', { leave: ['author'] }))
    expect(off.fates).toEqual(['unlaid'])
    expect(off.p.links).toEqual([[link.box, link.to, 0, undefined, '']])
  })
})

describe('an \\href group whose content is elements drawn as crops is drawn, and its link laid over it', () => {
  it('lays the group’s link over its crops (a journal’s volume and pages linked to a record)', () => {
    const ads = 'https://example.org/abs/2021J.505.5957'
    const m = member({
      els: [
        ['13', { kind: 'number', ink: [[1, 203, 685, 219, 693, 686]] }],
        ['15', { kind: 'number', ink: [[1, 221, 685, 239, 693, 686]] }],
      ],
      spans: [['12', { cmd: 'href', to: { url: ads } }]],
    })
    const link: Link = { box: [202, 684, 240, 694], to: { url: ads }, owner: [0, ''], text: '505,5957' }
    const { p, fates } = lay(
      m,
      [link],
      [
        { t: 'text', s: 'Baumgardt H., Vasiliev E., 2021, Zeitschrift, ' },
        {
          t: 'span',
          id: '12',
          content: [
            { t: 'el', id: '13' },
            { t: 'text', s: ' ' },
            { t: 'el', id: '15' },
          ],
        },
      ],
    )
    expect(p.members[0]!.state).toBe('laid')
    expect(fates).toEqual(['pair'])
    // (one box over the line the two crops are drawn on, from the first crop's left to the second's right)
    const crops = p.members[0]!.lines.flatMap(([y, , , it]) =>
      it.flatMap((x) =>
        'src' in x && x.piece !== 'label' ? [{ y, x: x.x, w: (x as unknown as { w: number }).w }] : [],
      ),
    )
    expect(crops).toHaveLength(2)
    expect(p.links).toHaveLength(1)
    const [b, to] = p.links[0]!
    expect(to).toEqual({ url: ads })
    expect(b[0]).toBeCloseTo(crops[0]!.x, 6)
    expect(b[2]).toBeCloseTo(crops[1]!.x + crops[1]!.w, 6)
  })
})

describe('the bare tier against the review of #707 (each red before its fix)', () => {
  it('tells apart two links whose characters differ only by punctuation (2.1 and 21: Codex, Devin)', () => {
    const { p, fates } = lay(
      member(),
      [
        bare('2.1', 'https://example.org/t-2.1', [150, 685, 170, 696]),
        bare('21', 'https://example.org/t-21', [180, 685, 200, 696]),
      ],
      [{ t: 'text', s: 'Siehe 2.1 und 21 dort.' }],
    )
    expect(fates).toEqual(['text', 'text'])
    expect(under(p).sort()).toEqual(
      [
        ['https://example.org/t-2.1', '2.1'],
        ['https://example.org/t-21', '21'],
      ].sort(),
    )
  })
  it('never lays a bare link over another target’s link group drawing the same text (Devin)', () => {
    const m = member({ spans: [['1', { cmd: 'href', to: { url: 'https://example.org/publisher' } }]] })
    const pub: Link = { box: [72, 685, 140, 696], to: { url: 'https://example.org/publisher' }, owner: [0, ''] }
    const { p, fates } = lay(
      m,
      [pub, bare('arXiv:2600.00011', ARXIV, [150, 673, 230, 684])],
      [
        { t: 'text', s: 'Verlag: ' },
        { t: 'span', id: '1', content: [{ t: 'text', s: 'arXiv:2600.00011' }] },
        { t: 'text', s: ', 2017.' },
      ],
    )
    expect(fates).toEqual(['pair', 'unmatched'])
    expect(p.links.map(([, to]) => to)).toEqual([{ url: 'https://example.org/publisher' }])
  })
  it('never lays a bare link over characters something else is drawn between (a crop inside the name: Devin)', () => {
    const m = member({
      kind: 'author',
      els: [['1', { kind: 'num', mark: 1, text: '1', ink: [[1, 92, 703, 95, 707, 700]] }]],
    })
    const link = bare('AnnLee', 'https://orcid.org/0000-0000-0000-0001', [72, 697, 110, 708])
    const { p, fates } = lay(
      m,
      [link],
      [
        { t: 'text', s: 'Ann' },
        { t: 'el', id: '1' },
        { t: 'text', s: ' Lee' },
      ],
      rulesFor('de', { leave: [] }),
    )
    expect([fates, p.links]).toEqual([['unmatched'], []])
  })
  it('never lays a link over the end of a longer number (2.1 is not the tail of 3.2.1: Devin)', () => {
    const link = bare('2.1', 'https://example.org/t-2.1', [150, 685, 170, 696])
    const { p, fates } = lay(member(), [link], [{ t: 'text', s: 'Wie Abschnitt 3.2.1 zeigt.' }])
    expect([fates, p.links]).toEqual([['unmatched'], []])
  })
  it('lays a link group whose text and crops fall on two lines one box a line, each over its own items (Devin)', () => {
    const ads = 'https://example.org/abs/2021J.505.5957'
    const m = member({
      lines: [
        [1, 0, 72, 140, 700, 707, 698, 72, 140, 0, 10],
        [1, 0, 72, 140, 688, 695, 686, 72, 140, 0, 10],
      ],
      els: [
        ['13', { kind: 'number', ink: [[1, 203, 685, 219, 693, 686]] }],
        ['15', { kind: 'number', ink: [[1, 221, 685, 239, 693, 686]] }],
      ],
      spans: [['12', { cmd: 'href', to: { url: ads } }]],
    })
    const link: Link = { box: [100, 684, 240, 708], to: { url: ads }, owner: [0, ''], text: 'Zeitschrift505,5957' }
    const { p, fates } = lay(
      m,
      [link],
      [
        { t: 'text', s: 'Baum H. ' },
        {
          t: 'span',
          id: '12',
          content: [
            { t: 'text', s: 'Zeitschrift ' },
            { t: 'el', id: '13' },
            { t: 'text', s: ' ' },
            { t: 'el', id: '15' },
          ],
        },
      ],
    )
    expect(fates).toEqual(['pair'])
    // (the lines that draw the group's items, each with the left and right edges of those items)
    const laid = p.members[0]!
    const f = laid.fit!.size
    const rows = laid.lines
      .map(([y, , , it]) => {
        const xs = it.flatMap((x) =>
          'src' in x && x.piece !== 'label'
            ? [x.x, x.x + (x as unknown as { w: number }).w]
            : 'face' in x && x.s.trim() === 'Zeitschrift'
              ? [x.x, x.x + 11 * 0.5 * f]
              : [],
        )
        return xs.length ? { y, x0: Math.min(...xs), x1: Math.max(...xs) } : null
      })
      .filter((r) => r !== null)
    expect(rows.length).toBe(2)
    expect(p.links).toHaveLength(2)
    p.links.forEach(([b], j) => {
      expect(b[0]).toBeCloseTo(rows[j]!.x0, 1)
      expect(b[2]).toBeGreaterThanOrEqual(rows[j]!.x1 - 0.5)
      expect(b[1] < rows[j]!.y && b[3] > rows[j]!.y).toBe(true)
    })
  })
})
