// U.lead over the part (a run-in lead, over the facts a part states): a babel name the part binds to the
// member after it in its flow (Placed.bound: amsthm's "Proof.", IEEEtran's "Abstract—", a class's "Appendix A") is that
// member's lead: the name's word in the target, the marks of the name's own text after it (Placed.tail), the joint TeX set
// after it (the member's own label on the name's line) and the original's glue after the joint, then the translation; the
// member's first line from the name's start, its label the name and the joint, drawn anew (its label group off), the name's
// text off with it. A threshold to pass, not a rule that every name is led (docs/PDF-READER.md §18.130): the name, its
// counter, the joint and the member's first object stand once each in TeX's order, and the word is drawn only where what TeX
// set before that object is known to be the pair's and every piece of it can be drawn as TeX set it: in its colour, the glue
// TeX's, and the prefix whole at one size, the member's (a mark at the name's size changes size with the word, one at the
// member's keeps its size, one at any other keeps the name). Else (a name whose part states no text of its own or a mark it
// states no tail for, a label that is no whole joint or that the add-on keeps with the member's text, ink that stays between
// the two, a mark at a size or in a colour the lead cannot draw it in, a piece no served face gives: lay/entry.ts) or where
// the name has no word of the target's, the name stays the original's and with it all TeX set before the member's text, the
// member's own label as it stands (never its laying's to take: lay/entry.ts' relabels); the member is set after it, its
// first line pinned by the name's ink and its room beside it stopped at the name, a heading of several lines on its first
// line after its number. Keeping the name leaves its member the original's with it where the member's laying could not leave
// its label where it stands: a label the add-on keeps in its text's group, and one on a line of a member set centred or
// flush right (lay/entry.ts).
import type { Placed } from '@readarxiv/format'
import type { TStyle } from '../breaker/tokens.ts'
import { type PaperReading, partsHold, tstyleOf } from './read.ts'

const LABEL_KEPT = 4
const PINNED = 2

/** a name's word in the target as S.names reads it for a lead (setNameOf's `lead`): its text and style */
export type NameWord = { text: string; st: TStyle }
/** the reading's lead (tokensOf2's `lead`): its parts in their styles, each with the glue TeX set after it on the line where
 *  another part follows (`gap`, in em of the size the lead is set at, the member's: the name's before its joint), its glue
 *  after the last, and the label it draws (the name's word and the joint) */
export type Lead = { parts: { text: string; st: TStyle; gap?: number }[]; gap?: number; drawn: string }
type Label = NonNullable<Placed['label']>

/** the text of the member's own label where it is the joint TeX set between the name (its first line `l`) and the member's
 *  text (its first line `f`), null where it is not: the name then stays the original's and the label as it stands (taken for
 *  none, its group went off with nothing drawn for it). The joint is on the name's line (its page, its box's baseline the
 *  name's within half a point: the box's, not each part's; the member's first line where the part states its line, no
 *  alignment of its own, no label of the kind `mark`); whole, its parts its every glyph
 *  (partsHold: "(1)", whose parts are `1` and `)`, is not) set end to end in their order on that page, as they are drawn (a
 *  part more than a carry's 0.05 pt after the one before it, the space of "Lemma 2:" or of "A :", is not: no part states
 *  that space; the lab's 244 pairs of parts stand -1.10 to 0.04 pt apart); and between the two: its box from the name's end
 *  on, as TeX sets what follows (within that 0.05 pt), or, punctuation alone, from after the name's start to past its end (a
 *  slanted name's last glyph leans over its stop, by 0.06 to 0.65 pt in 52 of the lab's 1,750), and to the member's text at
 *  most (none of the 1,750 ends past it). One whose text the part does not state is none either */
function jointOf(lb: Label, l: Placed['lines'][number], f: Placed['lines'][number]): string | null {
  const js = [lb.name, lb.num, lb.punct].filter((x) => x !== undefined)
  const text = js.map((x) => x[0]).join('')
  const bs = js.map((x) => x[1])
  return lb.ink[0] === l[0] &&
    Math.abs(lb.ink[5] - l[4]) <= 0.5 &&
    !(lb.line || lb.align || lb.kind === 'mark') &&
    partsHold(lb) &&
    bs.every((b, k) => b[0] === l[0] && (!k || (b[1] > bs[k - 1]![1] && b[1] <= bs[k - 1]![3] + 0.05))) &&
    (lb.ink[1] >= l[3] - 0.05 || (/^\p{P}+$/u.test(text) && lb.ink[1] > l[2] && lb.ink[3] > l[3])) &&
    lb.ink[3] <= f[2] &&
    text
    ? text
    : null
}

/** the member `led` set with the name before it as its lead, or null where the lead cannot be drawn anew */
export function ledBy(
  name: Placed,
  led: Placed,
  word: NameWord,
  designs: PaperReading['designs'],
): { m: Placed; lead: Lead } | null {
  const l = name.lines[0],
    f = led.lines[0],
    joint = led.label,
    plain = name.plain
  // (a name whose part states no text of its own: nothing to read its end from, a part made before)
  if (!l || !f || plain === undefined) return null
  // (the member's label no joint, or one the add-on cannot part from the member's text, Placed.fixed: not drawn anew)
  const jText = joint ? jointOf(joint, l, f) : ''
  if (jText === null || (joint && (led.fixed ?? 0) & LABEL_KEPT)) return null
  // (ink that stays between the name's start and the member's first object, a formula's crop as much as a letter: the lead
  // would be drawn over it or pushed past it, 31 to 66 pt from where the name stood in 9 of the lab's pairs. The member's
  // first line itself held (Line's KEPT, 1) or a held line of its on that line's band; ink no member owns beside its first
  // line (Room.stays); and, nearer its text than the half point a stay is stated clear of, a glyph's middle between the two
  // (Placed.join's second, read where the member has no label: with one, the label's own glyphs set it))
  const crosses = (x0: number, x1: number) => x1 > l[2] && x0 < f[2]
  if (
    f[9] & 1 ||
    led.lines.some((x) => x[9] & 1 && x[0] === f[0] && x[4] < f[5] && x[4] > f[6] && crosses(x[2], x[3])) ||
    led.room.stays?.some((s) => !s[0] && crosses(s[1], s[3])) ||
    (!joint && led.join?.[1])
  )
    return null
  // (the marks of the name's own text, "Proof." one word of the class's: Placed.tail, read over the name's whole text. Its
  // counter's where the counter ends with them ("Appendix S1.": drawn with the counter already), else the name's, which then
  // ends with them. A tail that is neither's end, and a text that ends with a mark the part states no tail for (a part made
  // before states none: no statement that the original has no mark), leave the name the original's)
  const counter = typeof name.text === 'string' ? undefined : name.text.counter?.[0]
  const tail = name.tail ?? []
  const tText = tail.map((t) => t[0]).join('')
  const stem = counter === undefined ? plain.slice(0, plain.length - tText.length) : plain
  if (!(counter ?? plain).endsWith(tText) || /[^\p{L}\p{N}]$/u.test(stem)) return null
  // (what TeX set after the name's word, in its order: those marks, then the joint, apart from the name where TeX set glue
  // between the two, none within a carry's 0.05 pt; and how many of them the word's own run draws: the counter's, set with
  // it, and a stop right after a word of the target's that ends with one, Russian's "Рис.", the word's own standing for the
  // original's, once (not for one TeX set apart from the name, nor for an ellipsis's first))
  const after = [...tail, ...(joint ? [[jText, joint.style] as const] : [])]
  const apart = !!joint && joint.ink[1] - l[3] > 0.05
  const once = word.text.endsWith('.') && (tText ? tText === '.' : jText === '.' && !apart)
  const inWord = counter !== undefined ? tail.length : once ? 1 : 0
  // (every piece as TeX set it or the name not drawn anew, the one statement of a lead's colours and sizes. The lead is set
  // whole at one size, the member's, which is above zero to the hundredth its glue is read in em of (a style may state
  // 0): a mark at the member's size keeps its size, one at the name's changes size with the word, set with it as TeX
  // set the two, and one at neither, a 7 pt stop after a 10 pt name, is not drawn so. A mark the word's run draws is
  // drawn in the name's colour: one in another is not the word's to draw. Every piece drawn states its colour, black as
  // black: the pieces are set over the member's style, and one that stated none took the member's (a black name and its
  // stop green before 2608.01567v1's green members))
  const sizes = [name.style.size, led.style.size].map((s) => Math.round(100 * s))
  if (sizes[1]! <= 0 || !after.every(([, st]) => sizes.includes(Math.round(100 * st.size)))) return null
  if (!after.slice(0, inWord).every(([, st]) => (st.fill ?? 0) === (name.style.fill ?? 0))) return null
  const piece = (text: string, st: Placed['style'], ts = tstyleOf(st, designs)) => ({
    text,
    st: { ...ts, color: st.fill ? `#${st.fill.toString(16).padStart(6, '0')}` : undefined },
  })
  const parts: Lead['parts'] = [piece(word.text, name.style, word.st), ...after.slice(inWord).map((x) => piece(...x))]
  // (the glue after the joint, or after the name where none stands between: TeX's, none within that 0.05 pt; and the glue
  // between the name and its joint, "Figure 1:" (without it "Abbildung1:"), after the last piece of the name's: every piece
  // on the line the original's separation after the one before it, as a run-in head's follower after the head, S.rowStart.
  // In em of the size the lead is set at, the member's, to the hundredth of a point a line states its own at and the
  // sizes above are compared at (Line's eleventh, read here before: the same number wherever the first line is at its
  // member's size, 1,816 of the lab's 1,818 pairs, and not that line's where it is at another: 7.97 under a style of 9.96
  // where its glyphs are mostly small capitals, the glue after 2608.13497v1's "Appendix A." a quarter wide. In em of the
  // style's size unrounded, 9.9626, the lab's pages laid both ways differ in coordinates alone, by 0.0057 pt at most)
  const glue = f[2] - (joint ? joint.ink[3] : l[3])
  const size0 = sizes[1]! / 100
  if (joint && apart) parts.at(-2)!.gap = (joint.ink[1] - l[3]) / size0
  const lead: Lead = { parts, gap: glue > 0.05 ? glue / size0 : 0, drawn: parts.map((x) => x.text).join('') }
  // (its label the name and the joint: drawn anew from the name's start)
  const ink: Label['ink'] = joint
    ? [l[0], l[2], Math.min(l[6], joint.ink[2]), Math.max(l[3], joint.ink[3]), Math.max(l[5], joint.ink[4]), l[4]]
    : [l[0], l[2], l[6], l[3], l[5], l[4]]
  return { m: { ...led, label: { kind: joint?.kind ?? 'head', ink, style: joint?.style ?? name.style } }, lead }
}

/** the member set after a name that stays the original's on its first line: that line pinned by the name's ink, its room
 *  beside it stopped at the name */
export function keptBefore(name: Placed, led: Placed): Placed {
  const l = name.lines[0],
    f = led.lines[0]
  if (!l || !f) return led
  const lines = led.lines.map((x, j) => (j ? x : ([...x] as typeof x)))
  lines[0]![9] = (lines[0]![9] ?? 0) | PINNED
  const side = led.room.side
  return {
    ...led,
    lines,
    ...(side ? { room: { ...led.room, side: [Math.max(side[0], l[3]), side[1]] as [number, number] } } : {}),
  }
}
