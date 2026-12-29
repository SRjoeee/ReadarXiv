// A table of a page, told by its level rules: which of the page's lines are its cells, and what each cell takes from its rows and
// its columns, worked out once a table: which lines are its own, how far it may be set, and how it stands.
import type { Box } from './glyphs.ts'
import type { L, Run } from './read.ts'

type Place = { x0: number; x1: number }
/** a cell: how far along its row it may be set, and what the lines of its column share: a left edge, a middle or a right one;
 *  `drawnOut`: it is of a line drawn out to both its edges, a word or a few of it, and stays the original's */
export type Cell = Place & { align: 'l' | 'c' | 'r'; drawnOut?: true }

/** the one box round these */
export const round = (all: readonly Box[]) =>
  all.reduce<Box>(
    (b, c) => [Math.min(b[0], c[0]), Math.min(b[1], c[1]), Math.max(b[2], c[2]), Math.max(b[3], c[3])],
    [Infinity, Infinity, -Infinity, -Infinity],
  )
/** things in groups: a thing begins one, or goes on with the group before it */
export const cut = <T>(all: readonly T[], goesOn: (group: T[], x: T, i: number) => boolean) =>
  all.reduce<T[][]>((groups, x, i) => {
    const b = groups[groups.length - 1]
    if (b && goesOn(b, x, i)) b.push(x)
    else groups.push([x])
    return groups
  }, [])
/** where the first of these is that `is`, all after it being so too */
function firstOf<T>(all: ArrayLike<T>, is: (x: T) => boolean): number {
  let [from, to] = [0, all.length]
  while (from < to) {
    const at = (from + to) >> 1
    if (is(all[at] as T)) to = at
    else from = at + 1
  }
  return from
}
/** which of `all` stand at a height of the page, from `low` to `high`, each as high as `of` says */
export function heightsOf<T>(all: readonly T[], of: (x: T) => readonly [low: number, high: number]) {
  const down = all.map((x) => [x, ...of(x)] as const).sort((a, b) => b[2] - a[2])
  const tall = down.reduce((h, [, low, high]) => Math.max(h, high - low), 0)
  return (low: number, high: number): T[] => {
    const out: T[] = []
    for (let i = firstOf(down, (x) => x[2] < high + tall); (down[i]?.[2] ?? low) > low; i++) {
      const [x, under] = down[i] as (typeof down)[number]
      if (under < high) out.push(x)
    }
    return out
  }
}
const inkOf = (l: L) => [l.ink[1], l.ink[3]] as const
const middle = ({ x0, x1 }: Place) => (x0 + x1) / 2
/** whether two stand one over the other, across the page */
const over = (a: Place, b: Place) => a.x0 < b.x1 && a.x1 > b.x0
const textOf = (l: L) => l.runs.map((r) => r.s).join('')
/** the blanks between a line's words */
const blanks = ({ runs }: L) =>
  runs.flatMap((r, i) => (r.s === ' ' ? [(runs[i + 1]?.x0 ?? r.x1) - (runs[i - 1]?.x1 ?? r.x0)] : []))
const like = (a: number, b: number, at?: L) => Math.abs(a - b) < 0.03 * (at?.size ?? 0)
const isNumber = (l: L) => /^\P{L}*\d\P{L}*$/u.test(textOf(l))

/** the blank between the runs of one text, at most, in their size: a word's space stretched to a line's end stays under it, and a
 *  table's columns stand further apart (of 3,063 lines of cells 5 have a wider one of their own, and it parts 282 of the 331
 *  pairs a paragraph's bound joined) */
const COLUMN = 0.6
/** the pieces of a line a table's column could be between: an upright line parts two as well, however close */
function pieces(rs: Run[], walls: Place[]): Run[][] {
  const out: Run[][] = []
  let [end, size] = [-Infinity, 0]
  for (const r of rs) {
    const gap = r.x0 - end
    const parted = walls.some((w) => middle(w) > end - 0.5 && middle(w) < r.x0 + 0.5)
    if (gap <= COLUMN * Math.max(r.size, size) && !parted) out.at(-1)?.push(r)
    else {
      out.push([r])
      size = 0
    }
    end = Math.max(end, r.x1)
    size = Math.max(size, r.size)
  }
  return out
}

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
  if (!ruled.length) return all.map(lineOf)
  const wallsAt = heightsOf(
    upright.map(([x0, low, x1, high]) => ({ x0, x1, low, high })),
    (w) => [w.low, w.high],
  )
  const barsAt = heightsOf(bars, (b) => [b[1], b[3]])
  const boxes = all.map((rs) => round(rs.map((r) => r.ink)))
  const wide = (b: Box) => (b[2] - b[0]) / 4
  const widths = new Map<number, number>()
  boxes.forEach((b, i) => {
    const w = Math.round(wide(b))
    widths.set(
      w,
      (all[i] as Run[]).reduce((n, r) => n + r.s.length, widths.get(w) ?? 0),
    )
  })
  const full = [...widths].sort((p, q) => q[1] - p[1])[0]?.[0] ?? 0
  const parted = new Map<number, L[]>()
  for (const rules of ruled) {
    const [left, , right] = rules[0] as Box
    const held = rules.map((): number[] => [])
    boxes.forEach(([x0, y0, x1, y1], i) => {
      if (!parted.has(i) && x0 + x1 > 2 * left && x0 + x1 < 2 * right)
        held[firstOf(rules, (r) => r[1] + r[3] < y0 + y1)]?.push(i)
    })
    // (what is between one rule and the next, where it is a table's: with the one before it, or the first of another)
    const tables: L[][][] = [[]]
    for (const [k, of] of held.entries()) {
      const lines = of.map((i) => {
        const [x0, low, x1, high] = boxes[i] as Box
        const walls = wallsAt(low, high).filter((w) => over(w, { x0, x1 }))
        return pieces(all[i] as Run[], walls).map(lineOf)
      })
      const texts = lines.flat()
      const at = heightsOf(texts, inkOf)
      const beside = k > 0 && texts.some((t) => at(...inkOf(t)).some((u) => !over(t, u)))
      const across = texts.some((t) => t.ink[2] - t.ink[0] > 0.9 * (right - left))
      const long = texts.filter((t) => Math.abs(wide(t.ink) - full) < 0.03 * full)
      if (!beside || across || 4 * long.length > texts.length) {
        tables.push([])
        continue
      }
      for (const [j, i] of of.entries()) parted.set(i, lines[j] as L[])
      tables.at(-1)?.push(texts)
    }
    for (const rows of tables) celled({ x0: left, x1: right }, rows, barsAt, wallsAt)
  }
  return all.flatMap((rs, i) => parted.get(i) ?? [lineOf(rs)])
}

type At<T> = (low: number, high: number) => T[]
/** the cells of a table (`rows`: its texts from one rule to the next, in the order they are drawn), told to its lines */
function celled(table: Place, rows: L[][], barsAt: At<Box>, wallsAt: At<Place>) {
  // (its columns, by its texts from the narrowest, each with how many it holds: a text over two of them is of neither)
  const columns: (Place & { of: number })[] = []
  const columnOf = (l: L) => {
    const [c, more] = columns.filter((c) => over(c, l))
    return more ? null : c
  }
  const all = rows.flat()
  for (const l of [...all].sort((a, b) => a.x1 - a.x0 - (b.x1 - b.x0))) {
    const c = columnOf(l)
    if (c) [c.x0, c.x1] = [Math.min(c.x0, l.x0), Math.max(c.x1, l.x1)]
    else if (c === undefined) columns.push({ x0: l.x0, x1: l.x1, of: 0 })
  }
  const edges = (l: Place) => [l.x0, middle(l), l.x1]
  for (const c of all.map(columnOf)) if (c) c.of++
  const sorted = [0, 1, 2].map((i) => Float64Array.from(all, (l) => edges(l)[i] as number).sort())
  /** how many texts have their left edge, their middle or their right one (0, 1, 2) at x */
  const standing = (x: number, i: number, by: number) => {
    const e = sorted[i] as Float64Array
    return firstOf(e, (v) => v > x + by) - firstOf(e, (v) => v >= x - by)
  }
  for (const texts of rows) {
    const near = heightsOf(texts, inkOf)
    const beside = (l: L) => near(...inkOf(l)).filter((t) => !over(t, l))
    const level = (l: L) => beside(l).filter((t) => Math.abs(t.base - l.base) < 0.1 * l.size)
    /** whether line m, drawn after l and under it, is of the next row: a rule parts them, only the next has others beside it, both
     *  have a number of one column beside them, or l had room for m's first word */
    const parted = (l: L, m: L, c: Place) => {
      const [has, next] = [level(l), level(m)]
      const text = textOf(m).trim()
      const word = ((m.x1 - m.x0) * text.search(/\s|$/)) / text.length
      return (
        barsAt(m.base, l.base).some(([x0, , x1]) => over(l, { x0, x1 }) && over(m, { x0, x1 })) ||
        (next.length > 0 && !beside(l).length) ||
        has.some((t) => isNumber(t) && next.some((u) => isNumber(u) && over(t, u))) ||
        c.x1 - c.x0 - (l.x1 - l.x0) > word + 0.25 * l.size
      )
    }
    const cells: L[][] = []
    for (const l of texts) {
      const [last, c] = [cells.at(-1)?.at(-1), columnOf(l)]
      if (last && c && columnOf(last) === c && over(last, l) && last.base > l.base && !parted(last, l, c))
        cells.at(-1)?.push(l)
      else cells.push([l])
    }
    const placed = cells.map((lines) => {
      const { size } = lines[0] as L
      const c = columnOf(lines[0] as L)
      const own = { x0: Math.min(...lines.map((l) => l.x0)), x1: Math.max(...lines.map((l) => l.x1)) }
      const shared = edges(own).map((x, i) => standing(x, i, 0.1 * size))
      // (a text over two columns stands in the middle of them, unless others of the table say where: one line drawn out to both
      // margins has parted a column that the others hold whole)
      const most = Math.max(...shared)
      const told = c ? c.of > lines.length : most > 1
      const align = c || told ? (['l', 'c', 'r'] as const)[shared.indexOf(most)] : 'c'
      const cell: Cell = { ...own, align: align ?? 'l' }
      for (const l of lines) l.cell = cell
      return { lines, cell, told, gap: COLUMN * size }
    })
    // (a cell's room: a column's gap short of the next text of its row, or half the blank between them where that one, no number,
    // may come nearer too; half a gap short of a wall; the table's end; as much on either side of its middle where it stands by
    // that; its own width where this cell alone says its column)
    const rooms = placed.map(({ lines, cell, told, gap }): Place => {
      if (!told) return cell
      const [, low, , high] = round(lines.map((l) => l.ink))
      const [others, upright] = [near(low, high).filter((t) => !lines.includes(t)), wallsAt(low, high)]
      const [from, to] = ([-1, 1] as const).map((by) => {
        const edge = (p: Place) => by * (by < 0 ? p.x0 : p.x1)
        const past = (p: Place) => by * (middle(p) - middle(cell)) > 0
        const facing = (p: Place) => by * (by < 0 ? p.x1 : p.x0)
        const stops = [
          edge(table),
          ...others.filter(past).map((t) => {
            const still = t.cell?.align === (by < 0 ? 'r' : 'l') || isNumber(t)
            return still ? facing(t) - gap : (facing(t) + edge(cell) - gap) / 2
          }),
          ...upright.filter(past).map((w) => facing(w) - gap / 2),
        ]
        return by * Math.max(edge(cell), Math.min(...stops))
      }) as [number, number]
      const [at, { align }] = [middle(cell), cell]
      const half = Math.min(at - from, to - at)
      if (align === 'c') return { x0: at - half, x1: at + half }
      return align === 'l' ? { x0: cell.x0, x1: to } : { x0: from, x1: cell.x1 }
    })
    for (const [i, { cell }] of placed.entries()) Object.assign(cell, rooms[i])
    // (TeX draws a line out by all its blanks alike: texts a like blank apart, two such blanks or more, from an edge others of the
    // table have to another, are the words of one, but where each of them between stands with another row's, a column's)
    const gaps = texts.map((l, i) => (texts[i - 1]?.base === l.base ? l.x0 - (texts[i - 1] as L).x1 : 0))
    for (const at of cut([...texts.keys()], ([i], k) =>
      like(gaps[i as number] as number, gaps[k] as number, texts[k]),
    )) {
      const [from, blank] = [at[0] as number, gaps[at[0] as number] as number]
      const of = texts.slice(Math.max(0, from - 1), from + at.length)
      const [first, last, apart] = [of[0] as L, of.at(-1) as L, of.flatMap(blanks)]
      const stands = (l: L, ...by: number[]) => by.some((i) => standing(edges(l)[i] as number, i, 0.2) > 1)
      if (blank <= 0 || apart.length + at.length < 2 || !apart.every((b) => like(b, blank, first))) continue
      if (stands(first, 0) && stands(last, 2) && !of.slice(1, -1).every((l) => stands(l, 0, 1, 2)))
        for (const l of of) (l.cell as Cell).drawnOut = true
    }
  }
}
