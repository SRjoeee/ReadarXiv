// A package of several documents, a paper and its supplement: arXiv compiles each and joins their PDFs in turn, as the package's
// 00README.json lists them. The first is prepared as the paper of one document is, and nothing of it is made again. Each after it is
// prepared as a paper of its own on the pages arXiv's PDF holds after those before it (prepare.ts withLater), its pages and its
// members numbered past theirs from the start, and what is told at the end is told of them all: their units, their pages' parts, one
// add-on of their sections in turn, and one head.
import type { Head, Unit } from '@readarxiv/format'
import type { Told } from './bundle/bundle.ts'
import type { DocPage } from './doc.ts'
import type { Instrument, Owners } from './instrument.ts'
import type { Member } from './locate/locate.ts'
import { isMemoryError } from './memory.ts'
import { inMemory, normalizePath } from './source/latex-front.ts'
import { analyze } from './source/paper-meta.ts'

const LIST = '00README.json'
/** each document after the package's first, as a package of it and those after it, made as it is asked for: the package, its list
 *  begun there. None where the package has no list of arXiv's, or one that does not say which files they are (its first not the one
 *  the package is compiled as, a name twice, or of no file it holds), or that cannot be read or written again, whatever fails: the
 *  paper is its first document's then. TeX is given the package as it came: what is made here is read by the source reader alone */
export function* laterPackages(files: ReadonlyMap<string, Uint8Array>): Generator<Map<string, Uint8Array>> {
  try {
    const list = JSON.parse(new TextDecoder().decode(files.get(LIST)))
    const documents: { filename: string }[] = list.sources.filter((s?: { usage: string }) => s?.usage === 'toplevel')
    const names = documents.map((s) => normalizePath(s.filename))
    if (names[0] !== analyze(inMemory(files)).main || new Set(names).size < names.length) return
    if (!names.every((n) => files.has(n))) return
    for (let k = 1; k < names.length; k++)
      yield new Map(files).set(LIST, new TextEncoder().encode(JSON.stringify({ ...list, sources: documents.slice(k) })))
  } catch (e) {
    if (isMemoryError(e)) throw e
  }
}

/** what a document after the first is made past: the pages and the members of those before it, the add-on over them (arXiv's PDF and it
 *  the document this one's section is appended to) and the units they told, each as the first of them to tell it did */
export interface Before {
  pages: number
  members: number
  addOn: Uint8Array
  told: Told
}

/** whether a document (`now`, its own units) tells one of those before it another way (a macro each defines its own way): one id,
 *  and no unit both can be drawn by. A heading's level is no part of what is compared: the head states each place's own (`depths`) */
export function toldTwoWays(before: Told, now: Told): boolean {
  const saidOf = ({ depth: _, ...u }: Unit) => JSON.stringify(u)
  return [...now].some(([id, u]) => before.has(id) && saidOf(before.get(id)!) !== saidOf(u))
}

/** whether a member has ink on a page past the `n`th: a line, an element's or its label's */
export const standsPast = (m: Member, n: number): boolean =>
  m.lines.some((l) => l[0] > n) ||
  m.elements.some(([, e]) => e.ink.some((k) => k[0] > n)) ||
  (m.labelAt?.ink[0] ?? 0) > n

/** a page with nothing on it, where another document's stands */
export const blankPage = ({ view, rotate }: DocPage): DocPage => ({
  glyphs: [],
  boxes: [],
  kinds: [],
  boxAt: [],
  points: [],
  view,
  rotate,
  unread: null,
})

/** a document's instrument stood after `n` pages of others: blank ones put before its own, so that its pages are numbered as arXiv's */
export function standAfter(ins: Instrument, n: number): void {
  const put = <T>(own: T[] | undefined, blank: T) => own?.unshift(...Array.from({ length: n }, () => blank))
  const none: Owners = { unit: new Int32Array(), role: new Uint8Array(), piece: new Int32Array() }
  put(ins.ink.pages, blankPage(ins.ink.pages[0]!))
  put(ins.glyphs, none)
  put(ins.boxes, none)
  put(ins.turned, none)
  put(ins.tex.paragraphEnds, [])
  put(ins.tex.frames, null)
  for (const at of ins.places ?? []) at.page += n
}

/** one head of two: the earlier's, every entry as it is, and the later's after them (its parts on the pages the earlier has none
 *  for). Every field a head may have is named, so that one the format gains is a type error here until it is joined */
export function joinedHead(a: Head, b: Head, addOn: Head['addOn']): Head {
  const both = <T>(x: T[] = [], y: T[] = []) => (x.length + y.length ? [...x, ...y] : undefined)
  const landed = new Set(a.targets?.map((t) => t[0]))
  const targets = b.targets?.filter((t) => !landed.has(t[0]))
  // (what PDF.js recovered from: arXiv's PDF is the same one)
  const recovered = b.recovered?.filter((r) => r[0] === 'B')
  return {
    format: a.format,
    paper: a.paper,
    made: a.made,
    original: a.original,
    addOn,
    units: [...a.units, ...b.units],
    parts: a.parts.map((d, i) => d ?? b.parts[i] ?? null),
    refused: both(a.refused, b.refused),
    outline: both(a.outline, b.outline),
    numbers: both(a.numbers, b.numbers),
    depths: both(a.depths, b.depths),
    texts: both(a.texts, b.texts),
    recovered: both(a.recovered, recovered),
    reduced: a.reduced,
    targets: both(a.targets, targets)?.sort((x, y) => (x[0] < y[0] ? -1 : 1)),
  } satisfies Record<keyof Head, unknown>
}
