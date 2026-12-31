// @vitest-environment node
// The marks a class sets after a unit's text (Placed.tail: amsthm's ")." after a theorem's note) are its marks after the unit's
// last letter, digit or element on the page. An element may set no glyph: a paper's own end mark drawn as a rule, a frame's four
// rules, an image. Read by the glyphs alone, the sentence's own stop before such a mark was the class's, and the translation set
// it twice, before the mark and after it. A paper of our own with each kind of end mark, and with a class's marks and no end
// mark, runs through the prepare (packages/engine's one entry) in the pinned TeX Live image, offline, its own compile standing
// for arXiv's PDF; each unit is laid (the typesetter's layPage) with a translation of our own, and the end of its last line
// read. Docker and the image are needed: without them the cases are skipped.
import { deflateSync, inflateSync } from 'node:zlib'
import * as PL from '@cantoo/pdf-lib'
import type { OutPiece, Part, Piece, Placed, Row, Unit } from '@readarxiv/format'
import { getDocument, OPS } from 'pdfjs-dist/legacy/build/pdf.mjs'
import { beforeAll, describe, expect, it } from 'vitest'
import type { BundleObject } from '../../packages/engine/src/bundle/bundle.ts'
import type { CompileRequest } from '../../packages/engine/src/compile/live.ts'
import { prepare } from '../../packages/engine/src/prepare.ts'
import { layPage } from '../../packages/typeset/src/lay/entry.ts'
import { rulesFor } from '../../packages/typeset/src/rules-for.ts'
import type { Metrics, Rows } from '../../packages/typeset/src/types.ts'
import { docker, runLatexmk } from './helpers/tex'

const PAPER = String.raw`\documentclass{article}
\usepackage{amsthm,amssymb}
\newtheorem{theorem}{Theorem}
\newcommand{\solidmark}{\hspace*{\fill}$\rule{0.17cm}{0.17cm}$}
\newcommand{\hollowmark}{\hspace*{\fill}{\fboxsep=0pt\framebox{\rule{0pt}{0.17cm}\hspace{0.17cm}}}}
\newcommand{\signmark}{\hspace*{\fill}\ensuremath{\blacksquare}}
\begin{document}
Our first paragraph of words of our own runs on past the end of its line and ends in a rule set as a square of ours, which
closes the solid argument. \solidmark

Our second paragraph of words of our own runs on past the end of its line and ends in a frame drawn as four rules, which
closes the hollow argument. \hollowmark

Our third paragraph of words of our own runs on past the end of its line and ends in a character of a font of signs, which
closes the lettered argument. \signmark

\begin{theorem}[a note of our own words]
Our fourth paragraph of words of our own stands under a note and closes with no mark of its own.
\end{theorem}
\end{document}
`

/** the prepare over the paper: arXiv's PDF its own compile, its units and parts read back */
async function prepared(tex: string): Promise<{ units: Unit[]; parts: Part[] }> {
  const files = new Map([['main.tex', new TextEncoder().encode(tex)]])
  const original = (await runLatexmk(files, { rerun: true })).pdf!
  const units: Unit[] = [],
    parts: Part[] = []
  const end = await prepare(() => ({ files, original, stored: null }), {
    paper: { id: '2612.99991', version: 1 },
    made: 'end-box-tail',
    tree: { year: '2025', served: ['2025'], fallback: '2025' },
    engines: ['pdflatex'],
    pdfjs: { getDocument, OPS } as never,
    documentOptions: { verbosity: 0 },
    PL: PL as never,
    deflate: (b) => new Uint8Array(deflateSync(b)),
    inflate: (b, limit) => new Uint8Array(inflateSync(b, { maxOutputLength: limit + 1 })),
    compile: (q: CompileRequest) => runLatexmk(new Map([...files, ...q.overrides]), q),
    stage: () => {},
    units: async () => {},
    instrument: async () => {},
    object: async (x: BundleObject) => {
      if (x.kind === 'units') units.push(...JSON.parse(new TextDecoder().decode(x.bytes)).units)
      if (x.kind === 'part') parts.push(JSON.parse(new TextDecoder().decode(x.bytes)))
    },
    note: () => {},
    now: () => performance.now(),
  })
  if (!('ok' in end) || !end.ok) throw new Error(`the prepare refused the paper: ${JSON.stringify(end).slice(0, 300)}`)
  return { units, parts }
}

/** a translation of our own of a unit: its words in capitals, its elements and groups where they stand */
const echo = (ps: readonly Piece[]): OutPiece[] =>
  ps.map((p) =>
    p.t === 'text' ? { t: 'text', s: p.s.toUpperCase() } : p.t === 'span' ? { t: 'span', id: p.id, content: echo(p.content) } : { t: 'el', id: p.id },
  )
const metrics: Metrics = { ready: () => true, advance: (_f, size, t) => (size * [...t].length) / 2, ink: () => [0.7, 0.2, 0] }

describe.skipIf(!docker)("the sentence's own stop before an end mark is set once", () => {
  let made: Awaited<ReturnType<typeof prepared>>
  beforeAll(async () => {
    made = await prepared(PAPER)
  }, 900_000)
  /** the end of the last line a reader gets for the unit whose text holds `words`: its letters, an ink drawn as a crop as `#` */
  const endOf = (words: string) => {
    const u = made.units.find((x) => x.content.some((p) => p.t === 'text' && p.s.replace(/\s+/g, ' ').includes(words)))!
    const row: Row = { id: u.id, ok: true, by: 'test', content: echo(u.content) }
    const rows: Rows = { get: (k) => (k === row.id ? row : undefined), done: true }
    const lines = made.parts.flatMap((part) => {
      const mine = new Set(part.flows.flat().flatMap((x: Placed) => (x.text === u.id ? [x.ord] : [])))
      return layPage(part, rows, rulesFor('de'), metrics).members.flatMap((m) => (mine.has(m.ord) && m.state === 'laid' ? m.lines : []))
    })
    return lines
      .at(-1)![3]
      .map((i) => ('src' in i && i.src ? '#' : i.s))
      .join('')
      .replace(/\s/g, '')
  }

  it('a rule set as a square', () => expect(endOf('solid argument')).toMatch(/SOLIDARGUMENT\.#$/))
  it('a frame of four rules', () => expect(endOf('hollow argument')).toMatch(/HOLLOWARGUMENT\.#$/))
  it('a character of a font', () => expect(endOf('lettered argument')).toMatch(/LETTEREDARGUMENT\.[^.]$/))
  it("no end mark: the class's own marks after a theorem's note stay", () =>
    expect(endOf('a note of our own words')).toMatch(/ANOTEOFOUROWNWORDS\)\.$/))
})
