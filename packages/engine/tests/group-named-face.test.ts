// A group whose command names a face is set in what its own glyphs are (packages/engine/src/locate/group-style.ts
// groupStyleOf, docs/PDF-READER.md §18.114): where they are set in the very font of the text around it and so not in the face
// its name sets on the face around it, the group states its glyphs' face, told apart as one the typesetter takes instead of its
// name's (SpanAt.face). ulem.sty's default, `\ULforem`, makes `\emph` and `\em` underline their text, upright: a reference's
// venue `\emph{…}` set upright and underlined was drawn italic, the group table and the typesetter both reading the face off the
// name. Where the glyphs are set as the name sets them (latex.ltx's `\emph` italic in upright text, upright in an italic
// theorem; `\textbf` bold), or in a font of their own (whatever a reading of its name tells), nothing is stated, and the group
// is laid as before. Words of our own.
import type { Piece } from '@readarxiv/format'
import { describe, expect, it } from 'vitest'
import type { StyleGlyph } from '../src/locate/facts.ts'
import { groupStyleOf } from '../src/locate/group-style.ts'

const t = (s: string): Piece => ({ t: 'text', s })
let n = 0
const group = (open: string, style: string, content: Piece[]): Piece & { id: string } => ({
  t: 'span',
  id: `s${n++}`,
  style,
  open,
  close: '}',
  content,
})
/** a text as TeX sets it: a glyph for each character that is no white space, in one font at one size */
const set = (s: string, base: string, size = 10): StyleGlyph[] =>
  [...s].filter((c) => !/\s/.test(c)).map((u) => ({ u, base, size, fill: -1 }))
const REGULAR = 'NimbusRomNo9L-Regu'
const ITALIC = 'NimbusRomNo9L-ReguItal'
const BOLD = 'NimbusRomNo9L-Medi'
const faceOf = (content: Piece[], glyphs: StyleGlyph[], cmd?: (s: Piece & { t: 'span' }) => string | undefined) =>
  groupStyleOf(
    content,
    glyphs,
    () => undefined,
    () => false,
    () => false,
    () => undefined,
    () => undefined,
    cmd,
  ).face

describe('a named group whose glyphs are not set in the face its name sets states their face', () => {
  it('ulem’s \\emph, upright in upright text: its upright face stated, told apart as taken instead of the name', () => {
    const venue = group('\\emph{', 'italic', [t('Proceedings of the Tenth Workshop')])
    const content = [t('A. Writer. A small result. In '), venue, t(', 2031.')]
    const glyphs = [
      ...set('A. Writer. A small result. In', REGULAR),
      ...set('Proceedings of the Tenth Workshop', REGULAR),
      ...set(', 2031.', REGULAR),
    ]
    const f = faceOf(content, glyphs)
    expect(f.groups.map(([id, st]) => [id, st.role, st.bold, st.slant])).toEqual([
      [venue.id, 'serif', undefined, undefined],
    ])
    expect(f.named).toEqual([venue.id])
  })
  it('ulem’s `{\\em …}`, upright in upright text (a bare group the instrument states with its command `em`): stated', () => {
    const venue = group('{', 'italic', [t('Tenth Workshop')])
    const content = [t('In '), venue, t(', 2031.')]
    const glyphs = [...set('In', REGULAR), ...set('Tenth Workshop', REGULAR), ...set(', 2031.', REGULAR)]
    const f = faceOf(content, glyphs, (s) => (s.id === venue.id ? 'em' : undefined))
    expect(f.named).toEqual([venue.id])
  })
  it('ulem’s \\emph in an italic theorem, set italic as the theorem is: stated italic', () => {
    const it0 = group('\\emph{', 'italic', [t('every such map')])
    const content = [t('Then '), it0, t(' is closed.')]
    const glyphs = [...set('Then', ITALIC), ...set('every such map', ITALIC), ...set('is closed.', ITALIC)]
    const f = faceOf(content, glyphs)
    expect(f.groups.map(([id, st]) => [id, st.slant])).toEqual([[it0.id, 1]])
    expect(f.named).toEqual([it0.id])
  })
  it('latex.ltx’s \\emph, italic in upright text and upright in an italic theorem: nothing stated', () => {
    const a = group('\\emph{', 'italic', [t('Proceedings of the Tenth Workshop')])
    const up = faceOf(
      [t('In '), a, t(', 2031.')],
      [...set('In', REGULAR), ...set('Proceedings of the Tenth Workshop', ITALIC), ...set(', 2031.', REGULAR)],
    )
    expect(up.groups).toEqual([])
    expect(up.named).toEqual([])
    const b = group('\\emph{', 'italic', [t('every such map')])
    const theorem = faceOf(
      [t('Then '), b, t(' is closed.')],
      [...set('Then', ITALIC), ...set('every such map', REGULAR), ...set('is closed.', ITALIC)],
    )
    expect(theorem.groups).toEqual([])
    expect(theorem.named).toEqual([])
  })
  it('\\textbf set bold, \\textit set italic, \\texttt in its own family: nothing stated', () => {
    const b = group('\\textbf{', 'bold', [t('Result')])
    const i = group('\\textit{', 'italic', [t('a fortiori')])
    const m = group('\\texttt{', 'mono', [t('make all')])
    const f = faceOf(
      [b, t(' holds '), i, t(' after '), m, t('.')],
      [
        ...set('Result', BOLD),
        ...set('holds', REGULAR),
        ...set('a fortiori', ITALIC),
        ...set('after', REGULAR),
        ...set('make all', 'NimbusMonL-Regu'),
        ...set('.', REGULAR),
      ],
    )
    expect(f.groups).toEqual([])
    expect(f.named).toEqual([])
  })
  it('a named group set in a font of its own, not the font around it: nothing stated, whatever its name’s reading tells', () => {
    // (a semibold whose name the reading does not know as bold, `…-SmBld`, and a bold italic it reads italic alone: the font is
    // not the text's around it, so the face is not the reading's to state; drawn by the name, bold, as before)
    const b = group('\\textbf{', 'bold', [t('Step one')])
    const semi = faceOf(
      [b, t(' comes first.')],
      [...set('Step one', 'OwnSans-SmBld'), ...set('comes first.', 'OwnSans-Regular')],
    )
    expect(semi.groups).toEqual([])
    expect(semi.named).toEqual([])
    const e = group('\\emph{', 'italic', [t('every such map')])
    const both = faceOf(
      [t('Then '), e, t(' is closed.')],
      [...set('Then', 'SFBX1000'), ...set('every such map', 'SFBI1000'), ...set('is closed.', 'SFBX1000')],
    )
    expect(both.named).toEqual([])
  })
  it('a named group whose text is all an element’s (a macro of the paper’s): nothing stated', () => {
    // (its letters found in the same word set again after it, regular, where its own glyphs are its ink: no reading of them)
    const name = 'ArrowRevelio'
    const b = group('\\textbf{', 'bold', [{ t: 'el', id: 'e1', kind: 'other', src: '\\attackname{}' } as Piece])
    const f = groupStyleOf(
      [t('We present '), b, t(', and then '), t(name), t(' again.')],
      [...set('We present', REGULAR), ...set(`, and then ${name} again.`, REGULAR)],
      (el) => (el.id === 'e1' ? name : undefined),
      () => false,
      () => false,
      () => undefined,
      () => undefined,
    ).face
    expect(f.named).toEqual([])
  })
  it('a group whose command names no face keeps its statement as before, never told apart as named', () => {
    const l = group('\\href{x}{', 'link', [t('the archive')])
    const f = faceOf(
      [t('See '), l, t(' now.')],
      [...set('See', REGULAR), ...set('the archive', BOLD), ...set('now.', REGULAR)],
    )
    expect(f.groups.map(([id, st]) => [id, st.bold])).toEqual([[l.id, 1]])
    expect(f.named).toEqual([])
  })
})
