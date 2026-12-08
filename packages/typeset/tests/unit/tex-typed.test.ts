// A row's text drawn with TeX's typed marks read as its roman font sets them (format's texTyped): a reply echoes the source's
// `` '' -- --- and today's four are drawn as before, byte for byte; the inverted marks are read too; a single quote mark or a
// backtick in a reply stays as typed (a reply is not TeX's source); nothing is read in the typewriter face (a group its command
// sets so, one the part states set in it, the text after a typewriter declaration); an address is an element, never read.
// Laid through layPage over a hand-made part, the run-in test's metric. Words of our own.
import type { Part, Placed, Row } from '@readarxiv/format'
import { describe, expect, it } from 'vitest'
import { layPage } from '../../src/lay/entry.ts'
import { rulesFor } from '../../src/rules-for.ts'
import type { Metrics } from '../../src/types.ts'

const em = (size: number, t: string) => [...t].reduce((s, ch) => s + size * (/[ .,]/u.test(ch) ? 0.25 : 0.5), 0)
const metrics: Metrics = {
  ready: () => true,
  advance: (_f, size, t) => em(size, t),
  ink: (_f, size, t) => [0.7 * size, 0.2 * size, em(size, t)],
}
const id = 'f'.repeat(64)
type Content = Extract<Row, { ok: true }>['content']
const member: Placed = {
  ord: 0,
  kind: 'para',
  text: id,
  lead: 12,
  style: { role: 'serif', size: 10, design: 'NimbusRomNo9L-Regu' },
  align: 'l',
  lines: [
    [1, 0, 60, 536, 700, 707, 698, 60, 536, 0, 10],
    [1, 0, 60, 536, 688, 695, 686, 60, 536, 0, 10],
    [1, 0, 60, 536, 676, 683, 674, 60, 536, 0, 10],
  ],
  room: { below: 23, next: 34 },
  els: [
    ['1', { kind: 'url', text: 'https://example.invalid/a--b', ink: [[1, 300, 698, 400, 707, 700]] }],
    ['5', { kind: 'macro', cmd: 'ttfamily', bare: 1, text: '', ink: [] }],
  ],
  spans: [
    ['2', { cmd: 'texttt' }],
    ['3', { cmd: 'pkg', style: { role: 'mono', size: 10 } }],
    ['4', {}],
  ],
}
const part: Part = {
  format: 1,
  page: 1,
  paper: { faces: { fonts: [['NimbusRomNo9L-Regu', 100]] }, bases: 1 },
  flows: [[member]],
}
const content: Content = [
  { t: 'text', s: "A. Writer, ``A title,'' pp. 12--34 --- a `quoted' word, don't !`Hola! at " },
  { t: 'el', id: '1' },
  { t: 'text', s: ', code ' },
  { t: 'span', id: '2', content: [{ t: 'text', s: "``raw'' --x" }] },
  { t: 'text', s: ', ' },
  { t: 'span', id: '3', content: [{ t: 'text', s: "``pkg''" }] },
  { t: 'text', s: ', ' },
  {
    t: 'span',
    id: '4',
    content: [
      { t: 'text', s: "``a'' " },
      { t: 'el', id: '5' },
      { t: 'text', s: "``b''" },
    ],
  },
  { t: 'text', s: '.' },
]
/** the member's drawn text, its items' characters in order, white space out */
const drawn = (): string => {
  const r: Row = { id, ok: true, by: 'test', content }
  const laid = layPage(part, { get: (k) => (k === id ? r : undefined), done: true }, rulesFor('de'), metrics)
    .members[0]!
  expect(laid.state).toBe('laid')
  return laid.lines
    .flatMap(([, , , items]) => items.flatMap((it) => ('src' in it ? [] : [it.s])))
    .join('')
    .replace(/\s/g, '')
}

describe('a row’s typed marks drawn as TeX’s roman font sets them', () => {
  it('today’s four as before; the inverted marks read; a single quote mark kept; nothing read in the typewriter face nor in an address', () => {
    // (before: "…don't!`Hola!athttps://example.invalid/a--b,code“raw”–x,“pkg”,“a”“b”." — the typewriter face read as the roman's,
    // the inverted marks not)
    expect(drawn()).toBe(
      "A.Writer,“Atitle,”pp.12–34—a`quoted'word,don't¡Hola!athttps://example.invalid/a--b,code``raw''--x,``pkg'',“a”``b''.",
    )
  })
})
