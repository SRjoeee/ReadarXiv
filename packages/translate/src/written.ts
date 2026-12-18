// A name a paper writes itself. A unit whose whole text is a babel name's English value (an own `\section*{Abstract}`, a
// class's "REFERENCES" head, the "Abstract." a class prints before the abstract's first line) is a title the target has a
// word for, babel's own: the chain answers it with that word and asks no translator (chain.ts settle), where the free
// engines answer the bare word by its other sense ("Abstract" the adjective). TeX's own names (`\abstractname`) never come
// here: the prepare marks them and the typesetter names them by the same table (@readarxiv/text NAME_WORDS).
//
// What makes a unit one, read off the unit as a translator is given it and nothing else (no page, no paper):
//   - its text, white space, one closing stop or colon and case aside (NFKC), is a name's English value; `figure` and `table`
//     aside, a float's label words and no title;
//   - its letters stand in one text piece, and every element it holds is one that sets nothing where it stands (`silent`):
//     a word in two groups (two links, two colours) or beside a formula, a note's mark or a citation is the translators';
//   - it states a title: a `heading`; text a class prints outside the source's units (the ink kinds of the body and the
//     page's furniture); or a paragraph or an abstract whose word stands in a group of its own, a title its author styled.
//     A unit of a float, a table, the bibliography or the title block, a theorem, a note, and a unit that states no kind, is
//     the translators': a list's bare "Index" is no title.
// A wrong reading costs a word (the target's heading word where a translator would have given another sense), never a
// layout: the row is the unit's own content with the word in the place of its letters, so every group, element, white space
// and closing mark stands where the unit holds it, and the page lays the row as it lays any (written-names.test.ts).
import { NAME_ENGLISH, NAME_KEYS, NAME_WORDS, type NameKey, nameWords } from '@readarxiv/text'
import type { Lang, OutPiece, Piece, UnitIn } from './contract.ts'
import { sha256Hex } from './sha256.ts'

/** the names that are titles: every key but the floats' label words */
const TITLES: ReadonlyMap<string, NameKey> = new Map(
  NAME_KEYS.filter((k) => k !== 'figure' && k !== 'table').map((k) => [
    NAME_ENGLISH[k].replace(/\s/gu, '').toLowerCase(),
    k,
  ]),
)
/** the kinds that state a title by themselves: a heading, and the text a class prints outside the source's units */
const TITLE_KINDS: ReadonlySet<string> = new Set([
  'heading',
  'inkorphan',
  'inkheads',
  'inkcontents',
  'inknotes',
  'inknames',
])
/** the kinds whose unit is a title only where its word stands in a group of its own */
const BLOCK_KINDS: ReadonlySet<string> = new Set(['para', 'abstract'])
const LETTER = /\p{L}/u

/** the unit's one text piece that holds letters, and whether it stands in a group; null where two hold letters, or an
 *  element sets something */
function wordOf(content: readonly Piece[]): { piece: Piece & { t: 'text' }; grouped: boolean; text: string } | null {
  let piece: (Piece & { t: 'text' }) | null = null
  let grouped = false
  let text = ''
  const walk = (ps: readonly Piece[], inGroup: boolean): boolean => {
    for (const p of ps) {
      if (p.t === 'el') {
        if (!p.silent) return false
      } else if (p.t === 'span') {
        if (!walk(p.content, true)) return false
      } else {
        text += p.s
        if (!LETTER.test(p.s)) continue
        if (piece) return false
        piece = p
        grouped = inGroup
      }
    }
    return true
  }
  return walk(content, false) && piece ? { piece, grouped, text } : null
}

/** the babel name a unit is, by what it states (the module's head); null for any other unit */
export function writtenName(u: UnitIn): NameKey | null {
  const title = u.kind !== undefined && TITLE_KINDS.has(u.kind)
  if (!title && !(u.kind !== undefined && BLOCK_KINDS.has(u.kind))) return null
  const w = wordOf(u.content)
  if (!w || (!title && !w.grouped)) return null
  const s = w.text.replace(/\s/gu, '').replace(/[.:]$/u, '').normalize('NFKC')
  return TITLES.get(s.toLowerCase()) ?? null
}

/**
 * A name's row in a target: the unit's own content, its letters' piece holding the target's word from its first letter to
 * its last (in capitals where the unit's are), every other piece as it is. Null where the unit is no name, or the target has
 * no word for it (babel's files give Traditional Chinese no "Proof"): the translators' then
 */
export function writtenRow(u: UnitIn, target: Lang): OutPiece[] | null {
  const key = writtenName(u)
  const word = key && nameWords(target)?.[key]
  if (!word) return null
  const w = wordOf(u.content)
  if (!w) return null
  const s = w.piece.s
  const from = s.search(LETTER)
  let to = s.length
  while (!LETTER.test(s[to - 1] as string)) to--
  const own = s.slice(from, to)
  const set = own === own.toUpperCase() && own !== own.toLowerCase() ? word.toLocaleUpperCase(target) : word
  const out = (ps: readonly Piece[]): OutPiece[] =>
    ps.map((p) =>
      p.t === 'text'
        ? { t: 'text', s: p === w.piece ? `${s.slice(0, from)}${set}${s.slice(to)}` : p.s }
        : p.t === 'el'
          ? { t: 'el', id: p.id }
          : { t: 'span', id: p.id, content: out(p.content) },
    )
  return out(u.content)
}

/** what a name's statement names besides the unit (bundle.ts askedOf): this rule's version and the digest of the names and
 *  every target's words, so that a row made before the rule, or under another word, is not the one a host keeps: the unit
 *  is asked again, and the chain answers it. A word edited moves it; the version moves with what `writtenName` reads */
export const WRITTEN_DIGEST = `w1:${sha256Hex(JSON.stringify([NAME_ENGLISH, NAME_WORDS]))}`
