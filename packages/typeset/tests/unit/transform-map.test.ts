// A text piece's map from what it is drawn as to its own characters (breaker/text.ts transformMap): read from the one table of
// TeX's typed marks the drawing reads (format's texTyped), in the same mode the drawing reads it, so that the two never differ:
// a reply's ligatures alone, a source's whole table, nothing in the typewriter face. Words of our own.
import { texTyped } from '@readarxiv/format'
import { describe, expect, it } from 'vitest'
import { transformMap } from '../../src/breaker/text.ts'

describe('a text piece’s map is read from the table it is drawn by', () => {
  it('maps every mark the drawing reads, each to the characters it stands for, in each mode', () => {
    const cases: [string, boolean | null][] = [
      ["A reply: !`Hola! ?`Qué? -- ``x'' don't", false],
      ["A source: it's `a' word --- and ``b''", true],
      ["A typewriter face: a--b ``c''", null],
      ['Two\nlines', false],
    ]
    for (const [s, mode] of cases) {
      const drawn = (mode === null ? s : texTyped(s, mode)).replace(/\n/g, ' ')
      const map = transformMap(s, drawn, mode)
      expect([s, map === null]).toEqual([s, false])
      // (each drawn character at the piece's characters it stands for: the drawn text read back through the table)
      const back = [...drawn].map((ch, k): [string, string] => [
        ch,
        s.slice(map!.from[k]!, map!.from[k]! + map!.span[k]!),
      ])
      for (const [ch, from] of back)
        expect([s, ch, (mode === null ? from : texTyped(from, mode)).replace(/\n/, ' ')]).toEqual([s, ch, ch])
    }
  })
  it('states no map where the drawn text is not what the table makes of the piece', () => {
    expect(transformMap('a--b', 'a-b', false)).toBeNull()
  })
})
