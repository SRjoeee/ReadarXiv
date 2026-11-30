// The normal form the tie rule compares a title and a surname in, against a reference's own text (link previews' D §6.3, as
// research [RA] measured it): Unicode's compatibility decomposition (NFKD: a ligature its letters, an accent a mark), every
// combining mark dropped (\p{M}), lower case, every run of characters that are neither a letter nor a number one space.
// "Stands in" is whole words: the one folded text bounded by spaces inside the other. No hyphen join: the reference's text is
// the source's (TeX's units), with no line ends and so no line-break hyphens.

/** a text in the rule's normal form */
export function fold(s: string): string {
  return s
    .normalize('NFKD')
    .replace(/\p{M}+/gu, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
}

/** whether folded `a` stands in folded `b` as whole words (an empty `a` stands nowhere) */
export function standsIn(a: string, b: string): boolean {
  return a !== '' && ` ${b} `.includes(` ${a} `)
}

/** the generational suffixes a name may end in, folded: never its surname */
const SUFFIXES = new Set(['jr', 'sr', 'ii', 'iii', 'iv'])

/** the words of a name that can be its surname: the part before a comma ("Last, First"), its trailing suffixes and one-letter
 *  words (initials) dropped from the end */
function namedWords(name: string, split: (s: string) => string[]): string[] {
  const comma = name.indexOf(',')
  const words = split(comma >= 0 ? name.slice(0, comma) : name)
  while (words.length > 0) {
    const last = fold(words[words.length - 1]!)
    if (!(SUFFIXES.has(last) || [...last].length <= 1)) break
    words.pop()
  }
  return words
}

/** the word of an author's name the surname test looks for in a reference's text: the name folded, its last word once a
 *  comma's tail, suffixes and initials are off ("F. C. van den Berg" berg, "J. Ortega-Gomez" gomez); null where none is left */
export function surnameOf(name: string): string | null {
  const words = namedWords(name, (s) => fold(s).split(' ').filter(Boolean))
  return words.length > 0 ? words[words.length - 1]! : null
}

/** the surname a card's quiet line shows, as the record writes it: the last whitespace word of the name once a comma's tail,
 *  suffixes and initials are off, its edges' punctuation trimmed ("Ortega-Gomez", "Berg" for "F. C. van den Berg"); null where
 *  none is left */
export function displaySurnameOf(name: string): string | null {
  const words = namedWords(name, (s) => s.split(/\s+/).filter((w) => fold(w) !== ''))
  const last = words.length > 0 ? words[words.length - 1]!.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, '') : ''
  return last !== '' ? last : null
}
