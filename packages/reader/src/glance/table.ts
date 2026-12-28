// A table of a page, told by its level rules alone: which lines of the page's text are its cells, and for each cell what is asked
// of it, worked out once a table from its rows and its columns: which lines are its own, how far it may be set, and how it stands.
import type { Box } from './glyphs.ts'
import type { L, Run } from './read.ts'

/** a cell: how far along its row it may be set, and what the lines of its column share: a left edge, a middle or a right one */
export type Cell = Place & { align: 'l' | 'c' | 'r' }
type Place = { x0: number; x1: number }

/** the one box round these */
export const round = (all: readonly Box[]) =>
  all.reduce<Box>(
    (b, c) => [Math.min(b[0], c[0]), Math.min(b[1], c[1]), Math.max(b[2], c[2]), Math.max(b[3], c[3])],
    [Infinity, Infinity, -Infinity, -Infinity],
  )
/** the blank between the runs of one text, at most, in their size: a word's space stretched to a line's end stays under it, and a
 *  table's columns stand further apart (of 3,063 lines of cells 5 have a wider one of their own, and it parts 282 of the 331
 *  pairs a paragraph's bound joined) */
const COLUMN = 0.6
const middle = (a: number, b: number) => (a + b) / 2
/** the pieces of a line a table's column could be between: a wall parts two as well, however close */
function pieces(rs: Run[], walls: Box[]): Run[][] {
  const out: Run[][] = []
  let [end, size] = [-Infinity, 0]
  for (const r of rs) {
    const at = middle(end, r.x0)
    const parted = walls.some((w) => Math.abs(middle(w[0], w[2]) - at) < Math.max(0.5, (r.x0 - end) / 2))
    if (!parted && r.x0 - end <= COLUMN * Math.max(r.size, size)) out.at(-1)?.push(r)
    else {
      out.push([r])
      size = 0
    }
    end = Math.max(size && end, r.x1)
    size = Math.max(size, r.size)
  }
  return out
}
/** where the first of these is that `is`, all after it being so too */
function firstOf<T>(all: readonly T[], is: (x: T) => boolean): number {
  let [from, to] = [0, all.length]
  while (from < to) {
    const at = (from + to) >> 1
    if (is(all[at] as T)) to = at
    else from = at + 1
  }
  return from
}
/** the lines of `all` that stand at a height of the page, from `low` to `high`: their ink, or the baseline it is off */
export function heightsOf(all: readonly L[]) {
  const ends = (l: L) => [Math.min(l.base, l.ink[1]), Math.max(l.base, l.ink[3])] as const
  const down = all.map((l) => [l, ...ends(l)] as const).sort((a, b) => b[2] - a[2])
  const tall = down.reduce((h, [, low, high]) => Math.max(h, high - low), 0)
  return (low: number, high: number): L[] => {
    const out: L[] = []
    for (let i = firstOf(down, (l) => l[2] < high + tall); i < down.length; i++) {
      const [l, under, over] = down[i] as (typeof down)[number]
      if (over <= low) break
      if (under < high) out.push(l)
    }
    return out
  }
}
const textOf = (l: L) => l.runs.map((r) => r.s).join('')
const isNumber = (l: L) => /^\P{L}*\d\P{L}*$/u.test(textOf(l))
/** whether two stand one over the other, across the page; whether two boxes meet */
const over = (a: Place, b: Place) => a.x0 < b.x1 && a.x1 > b.x0
const meet = (a: Box, b: Box) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1]

/** the page's lines, each told by `lineOf`; those of a table cut at its columns, each a cell's. A table is what level rules as wide,
 *  at the same place, have between them, where two texts stand side by side, none goes across, and three in four are no full line
 *  of the page's text, of the width the most of it has (the rules at a page's head and foot have all of it between them, in two
 *  columns). A page with no two such rules has none, and nothing of this is worked out for it. `bars`: the page's level lines;
 *  `upright`: what else a text may not be set over, its upright lines and its turned text */
export function cellsIn(all: Run[][], bars: Box[], upright: Box[], lineOf: (rs: Run[]) => L): L[] {
  const spans: Box[][] = []
  for (const b of bars.filter((b) => b[2] - b[0] > 40).sort((a, b) => b[1] - a[1])) {
    const span = spans.find(([a]) => a && Math.abs(a[0] - b[0]) < 3 && Math.abs(a[2] - b[2]) < 3)
    if (!span) spans.push([b])
    else if ((span.at(-1) as Box)[1] - b[3] > 3) span.push(b)
  }
  const ruled = spans.filter((s) => s.length > 1)
  if (!ruled.length) return once(all.map(lineOf))
  const walls = joined(upright)
  const boxes = all.map((rs) => round(rs.map((r) => r.ink)))
  const wide = (b: Box) => (b[2] - b[0]) / 4
  const widths = new Map<number, number>()
  boxes.forEach((b, i) => {
    const n = (all[i] as Run[]).reduce((n, r) => n + r.s.length, 0)
    widths.set(Math.round(wide(b)), (widths.get(Math.round(wide(b))) ?? 0) + n)
  })
  const full = [...widths].sort((p, q) => q[1] - p[1])[0]?.[0] ?? 0
  const cut = new Map<Run[], L[]>()
  const tables: { box: Box; rows: L[][] }[] = []
  for (const rules of ruled) {
    const [left, , right] = rules[0] as Box
    const held = rules.map((): number[] => [])
    boxes.forEach(([x0, y0, x1, y1], i) => {
      if (!cut.has(all[i] as Run[]) && x0 + x1 > 2 * left && x0 + x1 < 2 * right)
        held[firstOf(rules, (r) => r[1] + r[3] < y0 + y1)]?.push(i)
    })
    let table: (typeof tables)[number] | undefined
    held.forEach((of, k) => {
      const lines = of.map((i) => {
        const by = walls.filter((w) => meet(w, boxes[i] as Box))
        return pieces(all[i] as Run[], by).map(lineOf)
      })
      const texts = lines.flat()
      const at = heightsOf(texts)
      const beside = k > 0 && texts.some((t) => at(t.ink[1], t.ink[3]).some((u) => !over(t, u)))
      const across = texts.some((t) => t.ink[2] - t.ink[0] > 0.9 * (right - left))
      const long = texts.filter((t) => Math.abs(wide(t.ink) - full) < 0.03 * full)
      if (!beside || across || 4 * long.length > texts.length) {
        table = undefined
        return
      }
      for (const [j, i] of of.entries()) cut.set(all[i] as Run[], lines[j] as L[])
      const [top, low] = [rules[k - 1], rules[k]] as [Box, Box]
      table ??= tables[tables.push({ box: [left, low[3], right, top[1]], rows: [] }) - 1]
      table?.rows.push(texts)
      if (table) table.box[1] = low[3]
    })
  }
  const lines = once(all.flatMap((rs) => cut.get(rs) ?? [lineOf(rs)]))
  const kept = new Set(lines)
  for (const { box, rows } of tables) {
    const own = rows.map((r) => r.filter((l) => kept.has(l)))
    const [inner, beside] = [bars, walls].map((all) => all.filter((b) => meet(b, box))) as [Box[], Box[]]
    celled(box, own, inner, beside)
  }
  return lines
}
/** the lines, one printed again where it stands, a figure drawn twice for its weight, read once */
function once(lines: L[]): L[] {
  const seen = new Set<string>()
  return lines.filter((l) => {
    const at = `${l.x0.toFixed(1)} ${l.base.toFixed(1)} ${textOf(l)}`
    return !seen.has(at) && seen.add(at)
  })
}

/** the cells of a table (`rows`: its texts from one rule to the next, in the order they are drawn), told to its lines */
function celled(table: Box, rows: L[][], bars: Box[], walls: Box[]) {
  // (its columns, by its texts from the narrowest: a text over two of them is of neither)
  const columns: (Place & { edges: number[][] })[] = []
  const all = rows.flat()
  for (const l of [...all].sort((a, b) => a.x1 - a.x0 - (b.x1 - b.x0))) {
    const [c, more] = columns.filter((c) => over(c, l))
    if (!c) columns.push({ x0: l.x0, x1: l.x1, edges: [[], [], []] })
    else if (!more) [c.x0, c.x1] = [Math.min(c.x0, l.x0), Math.max(c.x1, l.x1)]
  }
  const columnOf = (l: L) => {
    const [c, more] = columns.filter((c) => over(c, l))
    return more ? undefined : c
  }
  const edges = ({ x0, x1 }: Place) => [x0, middle(x0, x1), x1]
  for (const l of all) for (const [i, v] of edges(l).entries()) columnOf(l)?.edges[i]?.push(v)
  for (const c of columns) for (const e of c.edges) e.sort((a, b) => a - b)
  for (const texts of rows) {
    const near = heightsOf(texts)
    /** the texts beside line l; and those on its baseline */
    const beside = (l: L) => near(l.ink[1], l.ink[3]).filter((t) => !over(t, l))
    const level = (l: L) => beside(l).filter((t) => Math.abs(t.base - l.base) < 0.1 * l.size)
    /** whether line m, drawn after l and under it, is of the next row: a rule parts them, only the next has others beside it, both
     *  have a number of one column beside them, or l had room for m's first word */
    const parted = (l: L, m: L, c: Place) => {
      const [has, next] = [level(l), level(m)]
      const text = textOf(m).trim()
      const word = ((m.x1 - m.x0) * text.search(/\s|$/)) / text.length
      return (
        bars.some((b) => b[1] < l.base && b[1] > m.base && [l, m].every((n) => n.x0 < b[2] && n.x1 > b[0])) ||
        (next.length > 0 && !beside(l).length) ||
        has.some((t) => isNumber(t) && next.some((u) => isNumber(u) && over(t, u))) ||
        c.x1 - c.x0 - (l.x1 - l.x0) > word + 0.25 * l.size
      )
    }
    const cells: L[][] = []
    for (const l of texts) {
      const last = cells.at(-1)?.at(-1)
      const c = columnOf(l)
      if (last && c && columnOf(last) === c && over(last, l) && last.base > l.base && !parted(last, l, c))
        cells.at(-1)?.push(l)
      else cells.push([l])
    }
    for (const lines of cells) {
      const { size } = lines[0] as L
      const c = columnOf(lines[0] as L)
      const own = { x0: Math.min(...lines.map((l) => l.x0)), x1: Math.max(...lines.map((l) => l.x1)) }
      const shared = edges(own).map((v, i) => {
        const e = c?.edges[i] ?? []
        return firstOf(e, (x) => x > v + 0.1 * size) - firstOf(e, (x) => x >= v - 0.1 * size)
      })
      const align = c ? (['l', 'c', 'r'] as const)[shared.indexOf(Math.max(...shared))] : 'c'
      // (its room: to the next text of its row, a column's gap before it, to half of one before a wall, or to the table's end)
      let [x0, , x1] = table
      const stop = (at: Place, gap: number) => {
        if (middle(at.x0, at.x1) < middle(own.x0, own.x1)) x0 = Math.max(x0, at.x1 + gap)
        else x1 = Math.min(x1, at.x0 - gap)
      }
      const [, low, , high] = round(lines.map((l) => l.ink))
      for (const t of near(low, high)) if (!lines.includes(t)) stop(t, COLUMN * size)
      for (const w of walls) if (w[1] < high && w[3] > low) stop({ x0: w[0], x1: w[2] }, (COLUMN * size) / 2)
      // (a column that this cell alone says is not told: it has its own place)
      const told = (c?.edges[0]?.length ?? 0) > lines.length
      const cell: Cell = {
        x0: told && align !== 'l' ? Math.min(x0, own.x0) : own.x0,
        x1: told && align !== 'r' ? Math.max(x1, own.x1) : own.x1,
        align: align ?? 'l',
      }
      for (const l of lines) l.cell = cell
    }
  }
}
/** upright lines, those that go on with one another (a table's are drawn a row at a time) as one */
function joined(walls: Box[]): Box[] {
  const out: Box[] = []
  for (const w of walls.sort((a, b) => Math.round(a[0]) - Math.round(b[0]) || a[1] - b[1])) {
    const last = out.at(-1)
    if (last && Math.abs(last[0] - w[0]) < 0.5 && Math.abs(last[2] - w[2]) < 0.5 && w[1] - last[3] < 2)
      out[out.length - 1] = round([last, w])
    else out.push(w)
  }
  return out
}
