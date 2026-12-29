// Whether the hyphen a line ends in is TeX's own break of a word or the word's: one decision, read of an element's glyphs by the
// prepare (engine locate/facts.ts lineEnd) and of a page's lines by the reader's glance (reader glance/read.ts).

/** the fewest letters TeX leaves before its hyphen: \lefthyphenmin (LaTeX's, English's) */
const LEFT_HYPHEN_MIN = 2
/** and after it: \righthyphenmin (LaTeX's, English's) */
const RIGHT_HYPHEN_MIN = 3
const escapeRe = (x: string) => x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
/** what a source says of the word a line's end breaks after `before` and before `after`: `hyphen` where it writes the word
 *  with a hyphen there (`anti-inflammatory`), `joined` where it writes it whole (`TensorCast`; TeX's own discretionary `\-`
 *  is no hyphen of the word's), null where it writes neither, or both; in any case (a plot's capitalized label "Success-|superior"
 *  whose paper writes "success-superior", 2610.21098v1 p8) */
function stated(source: string, before: string, after: string): 'hyphen' | 'joined' | null {
  if (!source) return null
  const text = source.replace(/\\-/g, '').replace(/[{}]/g, '')
  const has = (word: string) => new RegExp(`(?<!\\p{L})${escapeRe(word)}(?!\\p{L})`, 'iu').test(text)
  const hyphen = has(`${before}-${after}`)
  const joined = has(before + after)
  return hyphen === joined ? null : hyphen ? 'hyphen' : 'joined'
}
/** the word a line's end breaks after a hyphen: its letters before it and after it, whether it is the `first` after a space,
 *  whether a hyphen of its `own` follows before the next, whether TeX hyphenates its text at all (`never`), and the `source`
 *  where the word may be written elsewhere */
export interface BrokenWord {
  before: string
  after: string
  first: boolean
  own: boolean
  never?: boolean
  source?: string
}
/** `drop` where the hyphen is TeX's, `join` where it is the word's: the source's word for it where it states one, else TeX's
 *  rules for its own (the TeXbook ch. 14, tex.web §894-899; lineEnd's comment has the cases) */
export function wordBreak(w: BrokenWord): 'join' | 'drop' {
  const said = w.after ? stated(w.source ?? '', w.before, w.after) : null
  if (said) return said === 'hyphen' ? 'join' : 'drop'
  const tex =
    !w.never &&
    w.first &&
    !w.own &&
    [...w.before].length >= LEFT_HYPHEN_MIN &&
    [...w.after].length >= RIGHT_HYPHEN_MIN &&
    /^\p{Ll}/u.test(w.after) &&
    w.before !== w.before.toUpperCase()
  return tex ? 'drop' : 'join'
}
