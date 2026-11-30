// Semantic Scholar's Academic Graph API as this project asks it (link previews, phase 2; research [RM] S1): the fields asked of
// each record (never `tldr`, `contexts`, `citationStyles`, `openAccessPdf` or `embedding`), the two requests (a paper's
// `/references`, a page of up to 1,000 a request; the `/paper/batch` of up to 500 ids), the ids as those routes take them
// (`ARXIV:<id>`, `DOI:<doi>`), and the answers' schemas (a field this project did not ask for is stripped). The website's
// one caller of Semantic Scholar and the lab's pass-mark run both ask through these, so that they ask the same.
import { z } from 'zod'
import { arxivIdOf, doiOf } from './ids.ts'

/** what this project asks Semantic Scholar for, each record's fields (never tldr) */
export const S2_FIELDS = 'title,authors,year,venue,externalIds,abstract'
/** the most references one `/references` request answers (its `limit`'s ceiling, Semantic Scholar's API documentation) */
export const S2_REFERENCES_LIMIT = 1000
/** the most ids one `/paper/batch` request takes (Semantic Scholar's API documentation) */
export const S2_BATCH_MAX = 500
export const S2_API = 'https://api.semanticscholar.org/graph/v1'

/** an answer's record, as asked (unknown fields stripped) */
export const S2Record = z.object({
  paperId: z.string().nullable(),
  title: z.string().nullable(),
  year: z.number().int().nullable().optional(),
  venue: z.string().nullable().optional(),
  externalIds: z
    .record(z.string(), z.union([z.string(), z.number()]))
    .nullable()
    .optional(),
  abstract: z.string().nullable().optional(),
  authors: z.array(z.object({ authorId: z.string().nullable().optional(), name: z.string().nullable() })).optional(),
})
/** a page of `/references`: its records (`citedPaper`), and the offset of the next page where there is one */
export const S2References = z.object({
  offset: z.number().int().optional(),
  next: z.number().int().optional(),
  data: z.array(z.object({ citedPaper: S2Record })),
})
/** the batch's answer: a record, or null for an id it does not know, in the order asked */
export const S2Batch = z.array(S2Record.nullable())
export type S2Record = z.infer<typeof S2Record>
export type S2References = z.infer<typeof S2References>
export type S2Batch = z.infer<typeof S2Batch>

/** `ARXIV:<id>` or `DOI:<doi>`, as the batch and the paper route take them */
export function s2IdOf(id: { arxiv: string } | { doi: string }): string {
  return 'arxiv' in id ? `ARXIV:${id.arxiv}` : `DOI:${id.doi}`
}

/** a record's ids as the rule compares them: its arXiv id (its version dropped) and its DOI (lower-cased; one of arXiv's scheme
 *  is its arXiv id, and no DOI of its own) */
export function recordIdsOf(r: S2Record): { arxiv: string | null; doi: string | null } {
  const ext = r.externalIds ?? {}
  const a = typeof ext.ArXiv === 'string' ? arxivIdOf(ext.ArXiv.trim()) : null
  const d = typeof ext.DOI === 'string' && ext.DOI.trim() !== '' ? doiOf(ext.DOI.trim()) : null
  if (d && 'arxiv' in d) return { arxiv: a ?? d.arxiv, doi: null }
  return { arxiv: a, doi: d ? d.doi : null }
}
