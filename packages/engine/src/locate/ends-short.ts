// Whether the PDF our compile delivered (B) holds the paper to its end, read on the page it ends on.
import type { Mapping } from '../align/align.ts'
import type { Doc } from '../doc.ts'
import { bracketsOf } from './gaps.ts'
import { cutLines } from './lines.ts'

/**
 * Whether B stops before arXiv's PDF (A) does on B's last page: a class or a file that ends the run early (\stop) leaves a PDF with
 * no error, a log that closes as any does and, where it stops on the last page, A's page count. A then sets a whole line of its
 * own right after a glyph of B's text, before the next one. Of B's text its columns' bodies alone, a text block shipped whole one
 * too: a running head or foot says nothing of where the text ends. Where B sets other text there itself, the two differ, and
 * neither is short
 */
export function endsShort(B: Doc, A: Doc, m: Mapping): boolean {
  const p = B.pages.length - 1,
    body = bracketsOf({ ...B, pages: B.pages.slice(p) }, new Set()).inBody[0]!,
    glyphs = A.pages[p]!.glyphs,
    a0 = m.offA[p]!,
    b0 = m.offB[p]!
  for (let k = 0; k < body.length; k++) {
    const from = m.bToA[b0 + k]! - a0
    if (!body[k] || from < 0 || from >= glyphs.length || (body[k + 1] && m.bToA[b0 + k + 1]! < 0)) continue
    const run = [from]
    for (let i = from + 1; i < glyphs.length && m.aToB[a0 + i]! < 0; i++) run.push(i)
    if (cutLines(run, (i) => ({ page: p + 1, g: glyphs[i]! })).length > 1) return true
  }
  return false
}
