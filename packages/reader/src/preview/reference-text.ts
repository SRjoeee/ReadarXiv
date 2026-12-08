// A reference's own text, as its page draws it on A (link previews' §3.3 "A reference with no metadata", D §4.2): the citation
// card of phase 1 shows it. Read from the paper's units and its page's part, which the reader holds: the unit's text pieces,
// each element by its copy text as its part states it (El.text, the glyphs' text on A, else El.copy, its source's plain text:
// a formula as linear text), a forced break a space, a nested unit (a note's) nothing; never an element's TeX source. An element
// that states neither is nothing, and counted (`lost`: how often a reference loses text so is measured by the browser probe).
// White space collapsed. Its label (the bibliography's number or key, Label.num) apart: the card shows the text, the search's
// query leaves the label out.
// The reading itself is format's (`@readarxiv/format/cites` referenceText, over every member given), the one the citation rule
// reads too: the card reads the member its page's part places, the rule every member that places the reference on its pages.
// A reference set over two pages is one member, which every part that holds it holds whole (the bundle's whole flows), its
// every element there: the card reads all of it from either page's part, as the rule does (such a reference has no target in
// any case, docs/PDF-READER.md §20.3). Only a unit placed more than once (equal content set twice) is read by the rule over
// every placement, the card reading the one its part places first.
import type { Part, Unit } from '@readarxiv/format'
import { memberOf, referenceText as textOf } from '@readarxiv/format/cites'

export { memberOf }

/** the search's query at most, characters [start], cut at a word */
export const QUERY_MAX = 300

/** a reference's text in a page's part, its label apart, how many of its elements stated no text, and where each of its pieces
 *  stands in it (its links' words); null where the part places no member of the unit */
export function referenceText(unit: Unit, part: Part): ReturnType<typeof textOf> {
  const m = memberOf(part, unit.id)
  return m ? textOf(unit, [m]) : null
}

/** the search's query of a reference's text: its label off its head, cut at the last word boundary within QUERY_MAX */
export function queryOf(text: string, label: string | null): string {
  let s = text.trim()
  if (label && s.startsWith(label)) s = s.slice(label.length).trim()
  if (s.length <= QUERY_MAX) return s
  const cut = s.slice(0, QUERY_MAX + 1)
  const at = cut.lastIndexOf(' ')
  return (at > 0 ? cut.slice(0, at) : s.slice(0, QUERY_MAX)).trim()
}
