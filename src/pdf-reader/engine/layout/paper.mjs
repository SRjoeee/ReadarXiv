// The part of this module that stays in the old engine: what the moved front half never calls. The rest moved into the engine
// package (packages/engine/src/compile/paper.ts); this path imports it back and re-exports its names through its transition path. The cut-over
// deletes this file.
import { isMemoryError } from '@readarxiv/engine'
import { marksOfPdf } from './base.mjs'
import { readMarked } from './marks.mjs'
import { madeBibliography as bibliographyMade, markedOfPaper } from '@readarxiv/engine/today/compile/paper.ts'
import { withNames } from '../pipeline/live.mjs'
export { bibliographyKept, markedOfPaper, handoverOf, HostFailure } from '@readarxiv/engine/today/compile/paper.ts'

/** the engine package's madeBibliography (compile/paper.ts), the paper it opens again with the made .bbl today's as openPaper
 *  makes it (pipeline/live.mjs withNames: today's name rule's `kept`) */
export const madeBibliography = async (paper, o) => {
  const r = await bibliographyMade(paper, o)
  return r.paper ? { ...r, paper: withNames(r.paper) } : r
}

/**
 * A paper's layout marks (paper.d.mts): markedOfPaper's marked original, read once over the document `open` gives of its PDF, with
 * each stage's time, or the stage that failed with the times of those that ran. The base page (`base`) is the PDF the marks were
 * read from, so its marks are checked by being read: `check`, how many. A PDF that does not open and a reading that refuses are
 * each their stage's refusal; a failure of the host's compile (HostFailure) and a failed allocation go on as themselves
 */
export async function layoutMarksOfPaper(paper, { open, OPS, ...host }) {
  const made = await markedOfPaper(paper, host)
  if (made.refused) return made
  const ms = { ...made.ms }, t0 = performance.now()
  let read = null, base = made.base
  try {
    // (a copy: an opener may take the buffer it is given, as PDF.js hands it to its worker, and the base page is these bytes)
    const opened = await open(made.pdf.slice())
    let failed = null
    // (read once, a page at a time: the marks in memory, handed to the maker as they are, and the unit marks the left is
    // anchored by, from the same pages)
    try {
      read = await readMarked(opened.doc, made.log, { ...made.options, units: paper.units, OPS })
      if (base.pdf) base = { ...base, check: { marks: (await marksOfPdf(opened.doc)).size } }
    } catch (e) { failed = e }
    // (closed whatever the reading did; a failing close loses nothing, the marks are read, but a failed allocation)
    try { await opened.close() } catch (e) { if (isMemoryError(e)) failed = e }
    if (failed) throw failed
  } catch (e) { if (isMemoryError(e)) throw e; read = null } finally { ms.marks = Math.round(performance.now() - t0) }
  return read ? { marks: read.marks, unitMarks: read.unitMarks, base, ms } : { refused: 'marks', ms }
}
