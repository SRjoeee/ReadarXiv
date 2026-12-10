// A reference's own links in its card (docs/PDF-READER.md §20.7, "Its links"): what its entry links to on A, each at its own
// words in the card's text. The entry's links are the part's links its member owns that go out of the paper (Link.owner's
// member, Link.to.url: the citation rule's reading of a reference's addresses, engine cite/rule.ts), of a scheme the page's
// links take (compose/links.ts urlAllowed); a link's label's (Link.label) stands in no text of the card. Each is placed by what
// the part states of it, never by an address read in the text (a URL printed with no link stays text: missing is acceptable,
// wrong is not):
// - one an element owns (a \url, a \doi): its own characters (Link.text, white space aside) where they stand exactly once in that
//   element's text, else in the whole text exactly once meeting the element's place (the annotation may take in the stop after
//   it: "https://duckdb.org/.");
// - one of the member's text: the words of the member's link group that names its address (SpanAt.to, an \href's), where one
//   group does; where several do, the one whose text alone holds its characters;
// - one over bare words, no group naming its address (arXiv's over an identifier): its characters where they stand in the
//   whole text exactly once, white space aside, and there as whole words (Unicode's word boundaries, UAX #29: "1607" is no word
//   of "arXiv:1607.06450"; the typesetter's own reading of such a link, typeset emit/links.ts `bare`);
// - else none. Links of one address that meet, stand apart by white space alone, or stand in one element or group are one (an
//   \href or a \url set over two lines is two annotations, a \url broken after its "mlr." the stop under neither), never across
//   a gap a link of another address stands in (one element's "Code Data Demo" of addresses A, B and A is three links); two of
//   other addresses over one character are neither. CHANGED (round fb3): a word with two destinations is no link, and neither
//   is any link that touches it, however far a chain of them runs (each link tested against the furthest end of every link
//   before it, a withheld one's too): missing, never wrong. One address's link is formed whole before any is judged, so the
//   answer does not hang on the order of its annotations.
import type { Part, Placed } from '@readarxiv/format'
import { urlAllowed } from '../compose/links.ts'

/** a link of the card's text: its characters [from, to) in the text, and its address */
export interface EntryLink {
  from: number
  to: number
  url: string
}

const WHITE = /\s/
const WORD = /[\p{L}\p{N}]/u
const WORDS = typeof Intl.Segmenter === 'function' ? new Intl.Segmenter('en', { granularity: 'word' }) : null
/** whether text[from, to) is whole words: Unicode's word boundaries at both ends (where the platform has none, no letter or
 *  digit beside it) */
function whole(text: string, from: number, to: number): boolean {
  if (!WORDS) return !WORD.test(text[from - 1] ?? '') && !WORD.test(text[to] ?? '')
  const at = new Set<number>([0, text.length])
  for (const g of WORDS.segment(text)) at.add(g.index).add(g.index + g.segment.length)
  return at.has(from) && at.has(to)
}
const hrefOf = (u: string): string => {
  try {
    return new URL(u).href
  } catch {
    return u
  }
}

/** where `chars` (white space aside) stand in text[a, b) exactly once, white space aside: [from, to) in the text, else null */
function once(text: string, a: number, b: number, chars: string): [number, number] | null {
  const want = chars.replace(/\s+/g, '')
  if (!want) return null
  let s = ''
  const at: number[] = []
  for (let i = a; i < b; i++)
    if (!WHITE.test(text[i] as string)) {
      s += text[i]
      at.push(i)
    }
  const k = s.indexOf(want)
  if (k < 0 || s.indexOf(want, k + 1) >= 0) return null
  return [at[k] as number, (at[k + want.length - 1] as number) + 1]
}

/** the card's links of a reference's member `m` on its page's `part`, over its text and its pieces' places (format's
 *  referenceText `text` and `at`), in the text's order */
export function entryLinks(
  text: string,
  at: ReadonlyMap<string, readonly [number, number]>,
  m: Placed,
  part: Part,
): EntryLink[] {
  const groups = (m.spans ?? []).flatMap(([id, s]) =>
    s.to && 'url' in s.to && at.has(id)
      ? [{ id, url: hrefOf(s.to.url), at: at.get(id) as readonly [number, number] }]
      : [],
  )
  // (`of`: the element or group a link stands in, by which links of one address are one)
  const found: (EntryLink & { of: string | null })[] = []
  for (const l of part.links ?? []) {
    if (l.owner?.[0] !== m.ord || !('url' in l.to) || l.label || !urlAllowed(l.to.url)) continue
    const url = l.to.url
    const piece = l.owner[1]
    let r: readonly [number, number] | null = null
    let of: string | null = null
    if (piece !== '') {
      const el = at.get(piece)
      const w = el && l.text ? (once(text, el[0], el[1], l.text) ?? once(text, 0, text.length, l.text)) : null
      r = el && w && w[0] < el[1] && w[1] > el[0] ? w : null
      of = `el ${piece}`
    } else {
      const named = groups.filter((g) => g.url === hrefOf(url))
      const held =
        named.length > 1 && l.text ? named.filter((g) => once(text, g.at[0], g.at[1], l.text as string)) : named
      if (named.length && held.length === 1) {
        const g = held[0] as (typeof held)[number]
        r = g.at
        of = `group ${g.id}`
      } else if (!named.length && l.text) {
        const w = once(text, 0, text.length, l.text)
        r = w && whole(text, w[0], w[1]) ? w : null
      }
    }
    if (r) found.push({ from: r[0], to: r[1], url, of })
  }
  found.sort((a, b) => a.from - b.from || a.to - b.to)
  // (whether a found link of another address than `url` stands in text[from, to): some of its characters there)
  const crossed = (url: string, from: number, to: number): boolean =>
    found.some((f) => hrefOf(f.url) !== hrefOf(url) && Math.max(f.from, from) < Math.min(f.to, to))
  // (one address's links that meet, stand apart by white space alone or stand in one piece: one, formed FIRST, each address's
  // own, so that a link is judged whole: A over "alpha beta" and "gamma" is one link, and B over "beta" withholds all of it,
  // its "gamma" too, in either order of the annotations. Never across a gap a found link of another address stands in: one
  // element's "Code", "Data" and "Demo" of A, B and A are three links, where A joined over B's "Data" withheld all three)
  const one: typeof found = []
  for (const l of found) {
    const same = one.findLast((o) => hrefOf(o.url) === hrefOf(l.url))
    if (
      same &&
      (!/\S/.test(text.slice(same.to, l.from)) || (same.of !== null && same.of === l.of)) &&
      !crossed(l.url, same.to, l.from)
    )
      same.to = Math.max(same.to, l.to)
    else one.push({ ...l })
  }
  // (another address's over one character: neither. CHANGED (round fb3): every link is kept in `out`, a withheld one too, and
  // a link is tested against the furthest end of all of them (`end`), so that a word with two destinations withholds every
  // link that touches it, however far the chain runs: "one two", "two three", "three four" of three addresses are all
  // withheld, where the third had stood, its "three" under the second as well)
  const out: ((typeof found)[number] & { wrong?: true })[] = []
  let end = -1
  for (const l of one) {
    if (l.from < end) {
      for (const o of out) if (o.to > l.from) o.wrong = true
      out.push({ ...l, wrong: true })
    } else out.push({ ...l })
    end = Math.max(end, l.to)
  }
  return out.filter((l) => !l.wrong).map(({ from, to, url }) => ({ from, to, url }))
}
