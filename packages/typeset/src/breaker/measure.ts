// B.measure: each token's width at 100 px in its face, as the breaker reads it: a superscript's at 0.62 of it,
// small capitals' at their share (`sc`), a space's in its face, a lead's last token with the glue its class sets after it.
// A face is named by its canvas string (fontString), by which the host measures it and the tap's metrics tables key it.
// Its widths come from Metrics: the table adapter in tests and the gate (the tap's recorded widths), the canvas adapter in
// the reader.
import type { Metrics } from '../types.ts'
import { type Face, relOf, type Token } from './tokens.ts'

/** the canvas font string of a face at `px`: a role face's size its correction's share */
export const fontString = (face: Face, px: number): string =>
  face.id
    ? `${face.style === 'italic' ? 'italic ' : ''}${face.caps ? 'small-caps ' : ''}${face.weight} ${px * face.size}px ${face.family}`
    : `${face.style === 'italic' ? 'italic ' : ''}${face.caps ? 'small-caps ' : ''}${face.weight === 700 ? 'bold ' : ''}${px}px ${face.family}`

/** B.measure: the tokens with their widths at 100 px (new tokens; the given ones are not changed) */
export function measure(tokens: readonly Token[], metrics: Metrics): Token[] {
  const w100 = (s: string, face: Face) => metrics.advance(fontString(face, 100), 100, s)
  return tokens.map((t) => {
    if (t.space) return { ...t, w100: w100(' ', t.face!) * relOf(t) + (t.leadGap ?? 0) }
    if (typeof t.s === 'string' && t.face)
      return { ...t, w100: w100(t.s, t.face) * (t.sup ? 0.62 : (t.sc ?? 1)) * relOf(t) + (t.leadGap ?? 0) }
    return t
  })
}

/** the measures the breaker and the fit read of a run, at 100 px in its face (a token's ink is ink100 of its text): from
 *  Metrics, the canvas's numbers in the reader and the tap's recorded ones in the replays and the gate */
export type FitMeasure = {
  w100(s: string, face: Face): number
  ink100(s: string, face: Face): { a: number; d: number }
  /** a text token's ink100, kept with the token for the measure's life (one lay): read again where its text or its face is
   *  not the one it was measured with. Its answer is shared: read, never changed. Absent, ink100 of the token's text */
  tokenInk100?(t: { s: string; face: Face }): { a: number; d: number }
  /** how far right of its start its ink ends; null where the canvas gives none */
  inkRight100(s: string, face: Face): number | null
}
export function fitMeasure(metrics: Metrics): FitMeasure {
  // (a line's extent reads each of its tokens' ink at every state the fit tries, 2.9 million reads on 145 pages for 0.2
  // million texts: each read had built the face's font string and the host's key again. Kept by the token, for this measure
  // alone (the call's faces: Metrics answers from those loaded at the call's start), with the text and face it was read for:
  // a token whose text is cut in place (unit/marks.ts) or set in another face is read again. A token copied is another key)
  const inks = new WeakMap<object, { s: string; face: Face; a: number; d: number }>()
  const ink100 = (s: string, face: Face) => {
    const [a, d] = metrics.ink(fontString(face, 100), 100, s)
    return { a, d }
  }
  return {
    w100: (s, face) => metrics.advance(fontString(face, 100), 100, s),
    ink100,
    tokenInk100: (t) => {
      const hit = inks.get(t)
      if (hit?.s === t.s && hit.face === t.face) return hit
      const ink = { s: t.s, face: t.face, ...ink100(t.s, t.face) }
      inks.set(t, ink)
      return ink
    },
    inkRight100: (s, face) => {
      const r = metrics.ink(fontString(face, 100), 100, s)[2]
      return Number.isNaN(r) ? null : r
    },
  }
}
