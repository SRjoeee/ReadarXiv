// The ids a reference names (link previews' D §6.1 step 1, as research [RA]'s id truth read them): an arXiv identifier after
// one of its prefixes, its version dropped, never where a digit runs on past it, and only as arXiv's own documentation of its
// identifiers defines one (https://info.arxiv.org/help/arxiv_identifier.html): the new style `YYMM.NNNN`, its YYMM a year and a
// month, its number four digits from 0704 through 1412 and five from 1501 on; the old style `archive.SC/YYMMNNN`, an archive,
// optionally a period and a subject class, a slash, the year and month and three digits. arXiv writes an old-style id without its
// subject class (`math/0211159`: the preferred form of https://info.arxiv.org/help/arxiv_identifier_for_services.html, and its
// records' form), so the class is read and dropped, and a reference printing it pairs with a record of arXiv's form. What the
// scheme does not define (a number of four digits from 1501 on or five before it, a new-style id before 0704, a month 00 or
// over 12) is no id: never compared, never asked. A DOI by the DOI Handbook's grammar (the directory indicator `10.`, a
// registrant code of digits, a slash, a suffix of any characters but white space and the delimiters a source puts round it),
// its trailing sentence punctuation off, lower-cased (DOIs are case-insensitive). A DOI of arXiv's own scheme
// (`10.48550/arXiv.<id>`, its registrant code arXiv's) is that arXiv id.
//
// An address (a link's) is read as it means its characters: its escapes decoded once, by the URL's percent-decoding (a
// character it escapes, a DOI's `<`, `>` or slash, is that character; an escape escaped stays one escape), then read as a text
// is, but that a DOI in it runs to white space (a source's delimiters round a DOI are, in an address, characters it escaped:
// a SICI DOI's `<…>`). An address with a malformed escape (a `%` without two hexadecimal digits, or bytes that are not UTF-8)
// names no id: what it means is not told, and no reading of it is a guess.

/** where an arXiv id is named: after `arXiv:` (any case, white space allowed after its colon), an arXiv address's `abs/` or
 *  `pdf/` (any host, `abs/` alone too) */
const ARXIV_PREFIX = /arxiv:\s*|arxiv\.org\/(?:abs|pdf)\/|abs\//gi
/** an arXiv id at a point: new style (year, month, number), else old style (its archive lower case, its subject class two
 *  capitals, read and dropped; year, month, number), a version after it, and no digit after that */
const ARXIV_ID = /(?:(\d\d)(\d\d)\.(\d{4,5})|([a-z-]+)(?:\.[A-Z]{2})?\/(\d\d)(\d\d)(\d{3}))(?:v\d+)?(?!\d)/y
const DOI = /10\.\d{4,9}\/[^\s"<>{}]+/g
/** a DOI in an address, its escapes decoded: its suffix runs to white space */
const ADDRESS_DOI = /10\.\d{4,9}\/\S+/g
const DOI_TAIL = /[.,;:)\]]+$/
const ARXIV_DOI = /^10\.48550\/arxiv\.(.+)$/i

/** whether the MM of an id's YYMM is a month (arXiv's YYMM: the year's last two digits and the month, 01 to 12) */
function isMonth(mm: string): boolean {
  const month = Number(mm)
  // (January to December)
  return month >= 1 && month <= 12
}

/** the id a match of ARXIV_ID names as arXiv writes it, where the scheme defines it; else null */
function idOfMatch(m: RegExpExecArray): string | null {
  const [, yy, mm, num, archive, oyy, omm, onum] = m
  if (archive !== undefined) return isMonth(omm!) ? `${archive}/${oyy}${omm}${onum}` : null
  if (!isMonth(mm!)) return null
  const yymm = Number(`${yy}${mm}`)
  // (the number's digits by the YYMM, arXiv's scheme: four from 0704 through 1412, five from 1501 on, none before 0704)
  const digits = yymm >= 1501 ? 5 : yymm >= 704 ? 4 : 0
  return num!.length === digits ? `${yy}${mm}.${num}` : null
}

/** the arXiv ids named in a text, each once, in the order first named */
function arxivIdsOf(s: string, into: Set<string>): void {
  for (const m of s.matchAll(ARXIV_PREFIX)) {
    ARXIV_ID.lastIndex = m.index + m[0].length
    const at = ARXIV_ID.exec(s)
    const id = at ? idOfMatch(at) : null
    if (id) into.add(id)
  }
}

/** an arXiv id written whole (no prefix), as arXiv writes it: its version dropped, an old-style id's subject class dropped;
 *  null where it is none */
export function arxivIdOf(s: string): string | null {
  ARXIV_ID.lastIndex = 0
  const m = ARXIV_ID.exec(s)
  return m && m[0].length === s.length ? idOfMatch(m) : null
}

/** a DOI as the rule compares it: lower-cased; the arXiv id where it is of arXiv's scheme (`{ arxiv }`) */
export function doiOf(doi: string): { arxiv: string } | { doi: string } {
  const a = ARXIV_DOI.exec(doi)
  // (the id after arXiv's prefix, in the case it was written: an old-style id's subject class is upper case)
  const id = a ? arxivIdOf(a[1]!) : null
  return id ? { arxiv: id } : { doi: doi.toLowerCase() }
}

/** an address's characters as it means them: its escapes decoded once (the URL's percent-decoding, UTF-8); null where an escape
 *  is malformed */
function decoded(address: string): string | null {
  try {
    return decodeURIComponent(address)
  } catch {
    return null
  }
}

/** the ids a reference's sources name: its texts (its text, its elements' and groups' TeX) and its links' addresses, each
 *  source read apart, an address as it means its characters; each id once, sorted */
export function idsIn(texts: readonly string[], addresses: readonly string[] = []): { arxiv: string[]; doi: string[] } {
  const arxiv = new Set<string>()
  const doi = new Set<string>()
  const read = (s: string, dois: RegExp) => {
    arxivIdsOf(s, arxiv)
    for (const m of s.matchAll(dois)) {
      const d = doiOf(m[0].replace(DOI_TAIL, ''))
      if ('arxiv' in d) arxiv.add(d.arxiv)
      else doi.add(d.doi)
    }
  }
  for (const s of texts) read(s, DOI)
  for (const a of addresses) {
    const s = decoded(a)
    if (s !== null) read(s, ADDRESS_DOI)
  }
  return { arxiv: [...arxiv].sort(), doi: [...doi].sort() }
}
