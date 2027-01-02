import { deflateSync, inflateSync } from 'node:zlib'
import * as PL from '@cantoo/pdf-lib'
import type { Head, Part, Piece, Placed, Unit } from '@readarxiv/format'
import { getDocument, OPS } from 'pdfjs-dist/legacy/build/pdf.mjs'
import type { BundleObject } from '../../../packages/engine/src/bundle/bundle.ts'
import type { CompileRequest } from '../../../packages/engine/src/compile/live.ts'
import { prepare, type PrepareEnd } from '../../../packages/engine/src/prepare.ts'
import { layPage } from '../../../packages/typeset/src/lay/entry.ts'
import { rulesFor } from '../../../packages/typeset/src/rules-for.ts'
import { runLatexmk } from './tex'

/** the whole prepare over a paper of our own, TeX in Docker: arXiv's PDF is the paper's own compile, of `arxiv`'s files in the
 *  place of the paper's where the two are to differ; `options`, docker's own for the prepare's compiles. `runs`, each compile the
 *  prepare asked, the last the marked paper's whole */
type Run = Awaited<ReturnType<typeof runLatexmk>>
export type Prepared = { end: PrepareEnd; A: Uint8Array; head: Head | null; units: Unit[]; parts: Part[]; asked: CompileRequest[]; runs: Run[] }
export async function prepareWhole(sources: Readonly<Record<string, string | Uint8Array>>, arxiv: Readonly<Record<string, string>> = {}, options: readonly string[] = []): Promise<Prepared> {
  const bytes = (o: Readonly<Record<string, string | Uint8Array>>) => new Map(Object.entries(o).map(([f, t]): [string, Uint8Array] => [f, typeof t === 'string' ? new TextEncoder().encode(t) : t]))
  const files = bytes(sources)
  const A = (await runLatexmk(new Map([...files, ...bytes(arxiv)]), { rerun: true })).pdf!
  const made: Omit<Prepared, 'end'> = { A, head: null, units: [], parts: [], asked: [], runs: [] }
  const end = await prepare(() => ({ files, original: A, stored: null }), {
    paper: { id: '2612.99991', version: 1 },
    made: 'test',
    tree: { year: '2025', served: ['2025'], fallback: '2025' },
    engines: ['pdflatex'],
    pdfjs: { getDocument, OPS } as never,
    documentOptions: { verbosity: 0 },
    PL: PL as never,
    deflate: (b) => new Uint8Array(deflateSync(b)),
    inflate: (b, limit) => new Uint8Array(inflateSync(b, { maxOutputLength: limit + 1 })),
    compile: async (q) => {
      made.asked.push(q)
      const run = await runLatexmk(new Map([...files, ...q.overrides]), q, options)
      made.runs.push(run)
      return run
    },
    stage: () => {},
    units: async () => {},
    instrument: async () => {},
    object: async (x: BundleObject) => {
      if (x.kind === 'units') made.units.push(...JSON.parse(new TextDecoder().decode(x.bytes)).units)
      if (x.kind === 'part') made.parts.push(JSON.parse(new TextDecoder().decode(x.bytes)))
      if (x.kind === 'head') made.head = x.head
    },
    note: () => {},
    now: () => performance.now(),
  })
  return { ...made, end }
}

const wordsIn = (ps: readonly Piece[]): string => ps.map((p) => (p.t === 'text' ? p.s : p.t === 'span' ? wordsIn(p.content) : ' ')).join('')
/** the unit whose text holds `words` */
export const unitHolding = (m: Prepared, words: string): Unit | undefined => m.units.find((u) => wordsIn(u.content).replace(/\s+/g, ' ').includes(words))
/** the source's own paragraph from `start` to `end`, placed on the page with its lines: not a unit read off arXiv's page alone,
 *  which holds the same words where the source's was lost */
export const paragraphPlaced = (m: Prepared, start: string, end: string): boolean =>
  m.units.some((u) => {
    const words = wordsIn(u.content).replace(/\s+/g, ' ').trim()
    return u.kind === 'para' && words.startsWith(start) && words.endsWith(end) && m.parts.some((p) => p.flows.flat().some((x) => x.text === u.id && x.lines.length > 0))
  })
/** where the page's units hold `words`: [page, the member] for each member placed of a unit that does */
export const placedHolding = (m: Prepared, words: string): [number, Placed][] => {
  const id = unitHolding(m, words)?.id
  return m.parts.flatMap((p) => p.flows.flat().filter((x) => x.text === id).map((x): [number, Placed] => [p.page, x]))
}
/** a page as the reader lays it, each unit's translation its own words, in a face whose characters are half as wide as high */
export const laidBack = (m: Prepared, page: number) => {
  const rows = new Map(m.units.map((u) => [u.id, { id: u.id, ok: true, by: 'test', content: u.content }]))
  const metrics = { ready: () => true, advance: (_: string, size: number, t: string) => (size * [...t].length) / 2, ink: () => [0.7, 0.2, 0] }
  return layPage(m.parts.find((p) => p.page === page)!, { get: (id: string) => rows.get(id), done: true } as never, rulesFor('fr'), metrics as never)
}
