// A line of a member's own that stays (KEPT: a stretch of the original's the member holds, its ink never erased) on the baseline
// of one of its text lines, beside it, is ink that stays there: the text line's slot keeps off it, as off Room.stays (lay/adapt.ts,
// breaker/slots.ts B.slots). A figure text laid as a paragraph held such a stretch at a line's start, the rest of the line PINNED
// after it: the slot of that baseline was the block's measure, from the stretch's start, and the translation's line was printed
// over the stretch that stayed. On hand-made members, a measurer of fixed widths.
import type { Part, Placed, Row } from '@readarxiv/format'
import { describe, expect, it } from 'vitest'
import { layPage } from '../../src/lay/entry.ts'
import { rulesFor } from '../../src/rules-for.ts'
import type { Metrics, Rows } from '../../src/types.ts'

const metrics: Metrics = {
  ready: () => true,
  advance: (_f, size, t) => (size * [...t].length) / 2,
  ink: () => [0.7, 0.2, 0],
}
const rules = rulesFor('de')
const id = 'b'.repeat(64)
/** a paragraph of four lines from x 60; on its second baseline a held stretch (KEPT, x 60-84) and the rest of the line after it
 *  (PINNED, x 90-290) */
const member = (keptAt: 'start' | 'end'): Placed => ({
  ord: 0,
  kind: 'para',
  text: id,
  lead: 12,
  style: { role: 'serif', size: 10, design: 'NimbusRomNo9L-Regu' },
  align: 'j',
  lines: [
    [1, 0, 60, 290, 687.5, 695, 684, 60, 290, 0, 10],
    ...((keptAt === 'start'
      ? [
          [1, 0, 60, 84, 675.5, 683, 672, 60, 290, 1, 10],
          [1, 0, 90, 290, 675.5, 683, 672, 60, 290, 2, 10],
        ]
      : [
          [1, 0, 60, 260, 675.5, 683, 672, 60, 290, 2, 10],
          [1, 0, 266, 290, 675.5, 683, 672, 60, 290, 1, 10],
        ]) as Placed['lines']),
    [1, 0, 60, 290, 663.5, 671, 660, 60, 290, 0, 10],
    [1, 0, 60, 200, 651.5, 659, 648, 60, 290, 0, 10],
  ],
  room: { below: 20, next: 24 },
})
const part = (m: Placed): Part => ({
  format: 1,
  page: 1,
  paper: { faces: { fonts: [['NimbusRomNo9L-Regu', 100]] }, bases: 1 },
  flows: [[m]],
})
const row: Row = {
  id,
  ok: true,
  by: 'test',
  content: [
    {
      t: 'text',
      s: 'Ein Absatz, dessen Zeilen weiter laufen, als die erste hält, und noch eine Zeile und noch eine, bis er endet.',
    },
  ],
}
const rows: Rows = { get: (k) => (k === id ? row : undefined), done: true }

describe('a held stretch on a text line’s baseline is ink that stays beside it', () => {
  for (const keptAt of ['start', 'end'] as const)
    it(`keeps the line laid on that baseline off the stretch at its ${keptAt}`, () => {
      const m = member(keptAt)
      const [laid] = layPage(part(m), rows, rules, metrics).members
      expect(laid!.state).toBe('laid')
      const on = laid!.lines.filter(([y]) => Math.abs(y - 675.5) < 0.05)
      expect(on.length).toBe(1)
      const [, x0, x1] = on[0]!
      if (keptAt === 'start') expect(x0).toBeGreaterThanOrEqual(84)
      else expect(x1).toBeLessThanOrEqual(266)
    })
})
