// The ids a reference names (link previews' D §6.1 step 1, as research [RA]'s id truth read them): an arXiv identifier after
// one of its prefixes, read by the one reading of an arXiv id (format's `@readarxiv/format/cites` arxivIdAt: arXiv's grammar in
// arXiv's own case, the form arXiv writes, an old-style id's subject class dropped; what the scheme does not define is no id:
// never compared, never asked). A DOI by the DOI Handbook's grammar (the directory indicator `10.`, a registrant code of
// digits, a slash, a suffix of any characters but white space and the delimiters a source puts round it), its trailing
// sentence punctuation off, lower-cased: DOIs are case-insensitive by their standard, and the DOI's comparison is the one
// place an id's case is folded. A DOI of arXiv's own scheme (`10.48550/arXiv.<id>`, arXiv's DataCite prefix) is that arXiv id,
// its suffix read by the same grammar with its letters in any case (`10.48550/arxiv.math.ag/0211159` is `math/0211159`).
//
// An address (a link's) is read as it means its characters: its escapes decoded once, by the URL's percent-decoding (format's
// decodedAddress: a character it escapes, a DOI's `<`, `>` or slash, is that character; an escape escaped stays one escape), then
// read as a text is, but that a DOI in it is its characters to white space: a source's delimiters round a DOI are, in an address,
// characters it escaped (a SICI DOI's `<…>`), and an address holds no sentence, so no punctuation at its end is cut as a
// sentence's (a `)` it escapes or holds is the DOI's). An address with a malformed escape (a `%` without two hexadecimal digits,
// or bytes that are not UTF-8) names no id: what it means is not told, and no reading of it is a guess.
import { arxivIdAt, arxivIdOf, decodedAddress } from '@readarxiv/format/cites'

export { arxivIdOf }

/** where an arXiv id is named: after `arXiv:` (any case, white space allowed after its colon), an arXiv address's `abs/` or
 *  `pdf/` (any host, `abs/` alone too) */
const ARXIV_PREFIX = /arxiv:\s*|arxiv\.org\/(?:abs|pdf)\/|abs\//gi
const DOI = /10\.\d{4,9}\/[^\s"<>{}]+/g
/** a DOI in an address, its escapes decoded: its suffix runs to white space, its end its own */
const ADDRESS_DOI = /10\.\d{4,9}\/\S+/g
const DOI_TAIL = /[.,;:)\]]+$/
const ARXIV_DOI = /^10\.48550\/arxiv\.(.+)$/i

/** the arXiv ids named in a text, each once, in the order first named */
function arxivIdsOf(s: string, into: Set<string>): void {
  for (const m of s.matchAll(ARXIV_PREFIX)) {
    const id = arxivIdAt(s, m.index + m[0].length)?.id
    if (id) into.add(id)
  }
}

/** a DOI as the rule compares it: lower-cased; the arXiv id where it is of arXiv's scheme (`{ arxiv }`), its suffix read in any
 *  case (a DOI's case tells nothing) */
export function doiOf(doi: string): { arxiv: string } | { doi: string } {
  const a = ARXIV_DOI.exec(doi)
  const id = a ? arxivIdOf(a[1]!, true) : null
  return id ? { arxiv: id } : { doi: doi.toLowerCase() }
}

/** the ids a reference's sources name: its texts (its text, its elements' and groups' TeX) and its links' addresses, each
 *  source read apart, an address as it means its characters; each id once, sorted */
export function idsIn(texts: readonly string[], addresses: readonly string[] = []): { arxiv: string[]; doi: string[] } {
  const arxiv = new Set<string>()
  const doi = new Set<string>()
  // (a text's DOI with its trailing sentence punctuation off; an address's whole)
  const read = (s: string, dois: RegExp, prose: boolean) => {
    arxivIdsOf(s, arxiv)
    for (const m of s.matchAll(dois)) {
      const d = doiOf(prose ? m[0].replace(DOI_TAIL, '') : m[0])
      if ('arxiv' in d) arxiv.add(d.arxiv)
      else doi.add(d.doi)
    }
  }
  for (const s of texts) read(s, DOI, true)
  for (const a of addresses) {
    const s = decodedAddress(a)
    if (s !== null) read(s, ADDRESS_DOI, false)
  }
  return { arxiv: [...arxiv].sort(), doi: [...doi].sort() }
}
