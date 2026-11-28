// The ids a reference names (link previews' D §6.1 step 1, as research [RA]'s id truth read them): an arXiv identifier after
// one of its prefixes, by arXiv's own grammar of identifiers (new style `YYMM.NNNNN`, four or five digits after the point since
// 2015; old style `archive(.SUBJECT)/YYMMNNN`), its version dropped, and never where a digit runs on past it; a DOI by the DOI
// Handbook's grammar (the directory indicator `10.`, a registrant code of digits, a slash, a suffix of any characters but
// white space and the delimiters a source or an address puts round it), its trailing sentence punctuation off, lower-cased (DOIs
// are case-insensitive). A DOI of arXiv's own scheme (`10.48550/arXiv.<id>`, its registrant code arXiv's) is that arXiv id.

/** where an arXiv id is named: after `arXiv:` (any case, white space allowed after its colon), an arXiv address's `abs/` or
 *  `pdf/` (any host, `abs/` alone too) */
const ARXIV_PREFIX = /arxiv:\s*|arxiv\.org\/(?:abs|pdf)\/|abs\//gi
/** an arXiv id at a point: new style, else old style (its archive lower case, its subject class two capitals), a version
 *  after it, and no digit after that */
const ARXIV_ID = /(\d{4}\.\d{4,5}|[a-z-]+(?:\.[A-Z]{2})?\/\d{7})(?:v\d+)?(?!\d)/y
const DOI = /10\.\d{4,9}\/[^\s"<>{}]+/g
const DOI_TAIL = /[.,;:)\]]+$/
const ARXIV_DOI = /^10\.48550\/arxiv\.(.+)$/i

/** the arXiv ids named in a text, each once, in the order first named */
function arxivIdsOf(s: string, into: Set<string>): void {
  for (const m of s.matchAll(ARXIV_PREFIX)) {
    ARXIV_ID.lastIndex = m.index + m[0].length
    const id = ARXIV_ID.exec(s)
    if (id) into.add(id[1]!)
  }
}

/** an arXiv id written whole (no prefix), its version dropped; null where it is none */
export function arxivIdOf(s: string): string | null {
  ARXIV_ID.lastIndex = 0
  const m = ARXIV_ID.exec(s)
  return m && m[0].length === s.length ? m[1]! : null
}

/** a DOI as the rule compares it: lower-cased; the arXiv id where it is of arXiv's scheme (`{ arxiv }`) */
export function doiOf(doi: string): { arxiv: string } | { doi: string } {
  const a = ARXIV_DOI.exec(doi)
  // (the id after arXiv's prefix, in the case it was written: an old-style id's subject class is upper case)
  const id = a ? arxivIdOf(a[1]!) : null
  return id ? { arxiv: id } : { doi: doi.toLowerCase() }
}

/** the ids a reference's sources name (its text, its elements' and groups' TeX, its links' addresses), each source read
 *  apart, each id once, sorted */
export function idsIn(sources: readonly string[]): { arxiv: string[]; doi: string[] } {
  const arxiv = new Set<string>()
  const doi = new Set<string>()
  for (const s of sources) {
    arxivIdsOf(s, arxiv)
    for (const m of s.matchAll(DOI)) {
      const d = doiOf(m[0].replace(DOI_TAIL, ''))
      if ('arxiv' in d) arxiv.add(d.arxiv)
      else doi.add(d.doi)
    }
  }
  return { arxiv: [...arxiv].sort(), doi: [...doi].sort() }
}
