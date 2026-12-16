// A page's faces asked ahead of the composer's lay (compose/page.ts layAhead, reader.ts warmFirst): the lay tried, the faces
// each try waits for loaded before the next, until a try waits for none or for none it has not asked, or the demand goes.
import type { Part } from '@readarxiv/format'
import { describe, expect, it } from 'vitest'
import { type Lay, layAhead, type Page, type Rows } from '../src/compose/page.ts'

const part = { page: 1 } as unknown as Part
const rows: Rows = { get: () => undefined, done: true }
/** a lay whose tries wait for `waits` in turn (each a list of faces), then for none */
function lays(waits: [string, string][][]) {
  let n = 0
  const lay: Lay = (p) =>
    ({ page: p.page, wait: { rows: [], faces: waits[n++] ?? [] }, members: [], links: [] }) as unknown as Page
  return { lay, tries: () => n }
}

describe('layAhead', () => {
  it('loads the faces each try waits for before the next, and stops at the first that waits for none', async () => {
    const l = lays([
      [['cjk', 'attention']],
      [
        ['latin', 'Attention'],
        ['math', 'x'],
      ],
    ])
    const asked: string[][] = []
    const tries = await layAhead(
      l.lay,
      part,
      rows,
      async (fs) => void asked.push(fs.map(([f]) => f)),
      () => true,
    )
    expect(asked).toEqual([['cjk'], ['latin', 'math']])
    expect([tries, l.tries()]).toEqual([3, 3])
  })
  it('asks nothing more once the demand goes', async () => {
    const l = lays([[['cjk', 'attention']], [['latin', 'Attention']]])
    let wanted = true
    const asked: string[] = []
    await layAhead(
      l.lay,
      part,
      rows,
      async (fs) => {
        asked.push(...fs.map(([f]) => f))
        wanted = false
      },
      () => wanted,
    )
    expect(asked).toEqual(['cjk'])
    expect(l.tries()).toBe(1)
  })
  it('stops at a try that waits only for faces it asked already (a slice lost for now: the composer meets it), asking only the new', async () => {
    // (the second try waits for the CJK face again, its slice lost, and for a Latin face; the third for both again)
    const again: [string, string][] = [
      ['cjk', 'attention'],
      ['latin', 'x'],
    ]
    const l = lays([[['cjk', 'attention']], again, again, again])
    const asked: string[][] = []
    const tries = await layAhead(
      l.lay,
      part,
      rows,
      async (fs) => void asked.push(fs.map(([f]) => f)),
      () => true,
    )
    expect(asked).toEqual([['cjk'], ['latin']])
    expect(tries).toBe(3)
  })
})
