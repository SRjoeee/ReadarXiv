// U.lead over the part (a run-in lead, over the facts a part states): a babel name the part binds to the
// member after it in its flow (Placed.bound: amsthm's "Proof.", IEEEtran's "Abstract—", a class's "Appendix A") is that
// member's lead: the name's word in the target, the marks of the name's own text after it (Placed.tail), the joint TeX set
// after it (the member's own label on the name's line) and the original's glue after the joint, then the translation; the
// member's first line from the name's start, its label the name and the joint, drawn anew (its label group off), the name's
// text off with it. A threshold to pass, not a rule that every name is led (docs/PDF-READER.md §18.130): the name, its
// counter, the joint and the member's first object stand once each in TeX's order, and the word is drawn only where what TeX
// set before that object is known to be the pair's and can be drawn as TeX set it. Else (a mark of the name's the part
// states no tail for, a label that is no whole joint or that the add-on keeps with the member's text, ink that stays between
// the two) or where the name has no word of the target's, the name stays the original's, whole, and the member is set after
// it, its first line pinned by the name's ink and its room beside it stopped at the name.
import type { Placed } from '@readarxiv/format'
import type { TStyle } from '../breaker/tokens.ts'
import { type PaperReading, partsHold, tstyleOf } from './read.ts'

const LABEL_KEPT = 4
const PINNED = 2

/** a name's word in the target as S.names reads it for a lead (setNameOf's `lead`): its text and style */
export type NameWord = { text: string; st: TStyle }
/** the reading's lead (tokensOf2's `lead`): its parts in their styles, each with the glue TeX set after it on the line where
 *  another part follows (`gap`, in em of the member's first line's size: the name's before its joint), its glue after the
 *  last, and the label it draws (the name's word and the joint) */
export type Lead = { parts: { text: string; st: TStyle; gap?: number }[]; gap?: number; drawn: string }
type Label = NonNullable<Placed['label']>

/** the member's own label where it is the joint TeX set between the name and the member's text; null where the member has a
 *  label that is not (the name then stays the original's, the label as it stands: taken for none, its group went off with
 *  nothing drawn for it), undefined where it has none. The joint is on the name's line (its page and baseline; the member's
 *  first line where the part states its line, no line of its own, no raised mark), whole (its parts hold its every glyph,
 *  partsHold: "(1)", whose parts are `1` and `)`, is not; nor a word with its number, "Lemma 2:", whose space no part
 *  states), and stands between the two: its box from the name's end on, as TeX sets what follows (within a carry's 0.05 pt),
 *  or, punctuation alone, from after the name's start to past its end (a slanted name's last glyph leans over its stop, by
 *  0.06 to 0.65 pt in 52 of the lab's 1,750), and to the member's text at most */
function jointOf(name: Placed, led: Placed): Label | null | undefined {
  const l = name.lines[0],
    f = led.lines[0],
    lb = led.label
  if (!l || !f || !lb) return undefined
  const stop = !lb.name && !lb.num && /^\p{P}+$/u.test(lb.punct?.[0] ?? '')
  return lb.ink[0] === l[0] &&
    Math.abs(lb.ink[5] - l[4]) <= 0.5 &&
    !lb.line &&
    !lb.align &&
    lb.kind !== 'mark' &&
    partsHold(lb, false) &&
    !(lb.name && lb.num) &&
    (lb.ink[1] >= l[3] - 0.05 || (stop && lb.ink[1] > l[2] && lb.ink[3] > l[3])) &&
    lb.ink[3] <= f[2] + 0.05
    ? lb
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
    f = led.lines[0]
  if (!l || !f) return null
  const joint = jointOf(name, led)
  const jText = joint ? [joint.name, joint.num, joint.punct].flatMap((x) => (x ? [x[0]] : [])).join('') : ''
  // (a label that is no joint; a joint the add-on cannot part from the member's text, or one whose text the part does not
  // state: not drawn anew)
  if (joint === null || (joint && (!jText || (led.fixed ?? 0) & LABEL_KEPT))) return null
  // (ink that stays between the name's start and the member's first object, a formula's crop as much as a letter: the lead
  // would be drawn over it or pushed past it, 31 to 66 pt from where the name stood in 9 of the lab's pairs. The member's
  // first line itself held (Line's KEPT, 1) or a held line of its on that line's band; ink no member owns beside its first
  // line (Room.stays); and, nearer its text than the half point a stay is stated clear of, a glyph's middle between the two
  // (Placed.join's second, read where the member has no label: with one, the label's own glyphs set it))
  const crosses = (x0: number, x1: number) => x1 > l[2] && x0 < f[2]
  if (
    f[9] & 1 ||
    led.lines.some((x) => x !== f && x[9] & 1 && x[0] === f[0] && x[4] < f[5] && x[4] > f[6] && crosses(x[2], x[3])) ||
    led.room.stays?.some((s) => !s[0] && crosses(s[1], s[3])) ||
    (!joint && led.join?.[1])
  )
    return null
  // (the marks of the name's own text, "Proof." one word of the class's: Placed.tail, read over the name's whole text. Its
  // counter's where the counter ends with them ("Appendix S1.": drawn with the counter already), else the name's, which then
  // ends with them, each drawn after the word in its own style at the name's size (the lead sets one size: a mark at
  // another is not drawn so) and in its own colour, black stated as black (the member's is not taken for it). A tail that
  // is neither's end, and a text that ends with a mark the part states no tail for (a part made before states none: no
  // statement that the original has no mark), leave the name the original's)
  const counter = typeof name.text === 'string' ? undefined : name.text.counter?.[0]
  const tail = name.tail ?? []
  const tText = tail.map((t) => t[0]).join('')
  const plain = name.plain ?? ''
  const stem = counter === undefined ? plain.slice(0, plain.length - tText.length) : plain
  const sized = (size: number) => Math.round(100 * size) === Math.round(100 * name.style.size)
  if (
    !(counter ?? plain).endsWith(tText) ||
    /[^\p{L}\p{N}]$/u.test(stem) ||
    (counter === undefined && !tail.every((t) => sized(t[1].size)))
  )
    return null
  const hex = (fill?: number) => (fill ? `#${fill.toString(16).padStart(6, '0')}` : undefined)
  // (a stop after a word of the target's that ends with one, Russian's "Рис.": the word's own stands for the original's, once)
  const once = (mark: string) => mark === '.' && word.text.endsWith('.')
  const marks =
    counter !== undefined || once(tText)
      ? []
      : tail.map(([text, st]) => ({ text, st: { ...tstyleOf(st, designs), color: hex(st.fill) } }))
  const jSt = joint
    ? { ...tstyleOf(joint.style, designs), ...(joint.style.fill ? { color: hex(joint.style.fill) } : {}) }
    : null
  // (the glue after the joint, or after the name where none stands between: TeX's, none within a carry's 0.05 pt; and the
  // glue between the name and its joint, "Figure 1:" (without it "Abbildung1:"): every piece on the line the original's
  // separation after the one before it, as a run-in head's follower after the head, S.rowStart)
  const glue = f[2] - (joint ? joint.ink[3] : l[3])
  const between = joint ? joint.ink[1] - l[3] : 0
  const size0 = f[10] ?? led.style.size
  const parts: Lead['parts'] = [{ text: word.text, st: word.st }, ...marks]
  const apart = between > 0.05
  if (jSt && apart) parts.at(-1)!.gap = between / size0
  if (jSt && (apart || tText || !once(jText))) parts.push({ text: jText, st: jSt })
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
