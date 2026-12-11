// @vitest-environment node
// Where a comment begins, the source reader reads forward and carries what it read of a line from one position to the next
// (docs/PDF-READER.md §18.73, `commentsIn`): a position's comment is never found again by scanning back to its line's start.
// Read so for each command of a macro's body (operandAt, whether TeX runs it) and each match of a search over a file, a body
// or a file written on one line was read once per position, quadratic in the line: 3,000 commands on a line, 182 ms; 12,000,
// 2.7 s. The work is counted, never timed: through the reading's public entries (readsOn, loadProject), the characters the
// searches for a line break pass (String.prototype.indexOf and lastIndexOf for '\n', how a reader finds the line a position
// stands on), at two sizes, twice the text twice the work, never four times; and of the reader itself, every character it
// reads, each by index or passed by a search. Texts of our own.
import { describe, expect, it } from 'vitest'
import { commentsIn, inMemory, loadProject, readsOn } from '../../src/source/latex-front.ts'

/** the characters the searches for a line break pass while `run` runs */
function linePasses(run: () => void) {
  const index = String.prototype.indexOf,
    last = String.prototype.lastIndexOf
  let passed = 0
  String.prototype.indexOf = function (this: string, s: string, from?: number) {
    const r = index.call(this, s, from)
    if (s === '\n') passed += (r < 0 ? this.length : r) - Math.min(this.length, Math.max(0, from ?? 0))
    return r
  }
  String.prototype.lastIndexOf = function (this: string, s: string, from?: number) {
    const r = last.call(this, s, from)
    if (s === '\n') passed += Math.min(this.length - 1, from ?? this.length) - r
    return r
  }
  try {
    run()
  } finally {
    String.prototype.indexOf = index
    String.prototype.lastIndexOf = last
  }
  return passed
}
/** the characters a reader of `text`'s comments reads while it is asked `positions` in their order: each read by index, and
 *  each a search passes */
function readerReads(text: string, positions: readonly number[]) {
  let reads = 0
  const target = new String(text)
  const s = new Proxy(target, {
    get(t, p) {
      if (typeof p === 'string' && /^\d+$/.test(p)) reads++
      if (p === 'indexOf' || p === 'lastIndexOf')
        return (x: string, from?: number) => {
          const r = p === 'indexOf' ? text.indexOf(x, from) : text.lastIndexOf(x, from)
          reads += p === 'indexOf' ? (r < 0 ? text.length : r) - (from ?? 0) : (from ?? text.length) - r
          return r
        }
      const v = Reflect.get(t, p, t)
      return typeof v === 'function' ? v.bind(t) : v
    },
  })
  const comment = commentsIn(s as unknown as string)
  for (const at of positions) comment(at)
  return reads
}
/** where the comment s[at] is inside begins, by the definition: the unescaped % before it on its line, a backslash and the
 *  character after it a pair; -1 where it is in none */
function commentOf(s: string, at: number) {
  for (let k = s.lastIndexOf('\n', at - 1) + 1; k < at; k++) {
    if (s[k] === '\\') k++
    else if (s[k] === '%') return k
  }
  return -1
}
/** a name of letters alone for k (TeX's control word): a, b, …, z, ba, bb, … */
const letters = (k: number): string => (k < 26 ? '' : letters(Math.floor(k / 26))) + String.fromCharCode(97 + (k % 26))
const enc = (s: string) => new TextEncoder().encode(s)

describe('a comment is read forward, never by scanning back to its line’s start (round fb3)', () => {
  it('a macro’s body on one line: twice its commands, twice the work', () => {
    const body = (n: number) => Array.from({ length: n }, (_, k) => `\\textbf{w${k}} \\string\\url x`).join(' ')
    const work = [1_000, 2_000].map((n) => linePasses(() => readsOn(body(n))))
    expect(work[1]! / Math.max(1, work[0]!)).toBeLessThan(3)
    // (each reading as before: the last command \\url's operand, the body's last call \\textbf complete)
    expect(readsOn(body(3))).toBe(false)
  })
  it('a paper whose preamble and body are each one line: twice its definitions and addresses, twice the work', () => {
    const paper = (n: number) =>
      [
        '\\documentclass{article}',
        Array.from({ length: n }, (_, k) => `\\newcommand{\\c${letters(k)}}{x} \\def\\d${letters(k)}{y}`).join(' '),
        '\\begin{document}',
        Array.from({ length: n }, (_, k) => `See \\url{https://example.org/${k}%7E} and \\string\\url{a}.`).join(' '),
        '\\end{document}',
        '',
      ].join('\n')
    const read = (n: number) => () =>
      loadProject(inMemory(new Map([['main.tex', enc(paper(n))]])), 'main.tex', { tables: true })
    const work = [200, 400].map((n) => linePasses(read(n)))
    expect(work[1]! / Math.max(1, work[0]!)).toBeLessThan(3)
  })
  it('the reader reads a line once while the positions asked go forward, a look back its own line alone', () => {
    const line = (n: number) => Array.from({ length: n }, (_, k) => `\\w${letters(k)} x`).join(' ')
    const every = (t: string) => Array.from({ length: t.length + 1 }, (_, k) => k)
    const forward = [1_000, 2_000].map((n) => readerReads(line(n), every(line(n))))
    expect(forward[1]! / forward[0]!).toBeLessThan(3)
    expect(forward[1]!).toBeLessThanOrEqual(2 * line(2_000).length)
    // (a look back from each line's first position to the line before it, as operandAt looks past a line's end: each line
    // read a few times, never once a position)
    const lines = (n: number) => Array.from({ length: n }, () => line(20)).join('\n')
    const back = (t: string) => every(t).flatMap((k) => (t[k - 1] === '\n' ? [k - 2, k] : [k]))
    const looked = [100, 200].map((n) => readerReads(lines(n), back(lines(n))))
    expect(looked[1]! / looked[0]!).toBeLessThan(3)
    expect(looked[1]!).toBeLessThanOrEqual(4 * lines(200).length)
  })
  it('the reader answers every position as the definition does, in any order asked', () => {
    const texts = [
      'plain text, no comment',
      'a % comment\nnext line\n% whole line\n\nend',
      'an escaped \\% sign, then % a comment',
      'a pair \\\\% then a comment, \\\\\\% escaped',
      'a line ending in a backslash\\\nthen % one',
      '%\n%%\n\\%%\n\\\\%\n',
      '\\url{a%b} % c \\% d\n\\% e % f',
    ]
    for (const t of texts) {
      const all = Array.from({ length: t.length + 2 }, (_, k) => k)
      const want = all.map((at) => commentOf(t, at))
      const shuffled = [...all].sort((a, b) => ((a * 2_654_435_761) % 97) - ((b * 2_654_435_761) % 97) || a - b)
      for (const order of [all, [...all].reverse(), shuffled]) {
        const comment = commentsIn(t)
        const got = new Map(order.map((at) => [at, comment(at)]))
        expect([t, all.map((at) => got.get(at))]).toEqual([t, want])
      }
    }
  })
})
