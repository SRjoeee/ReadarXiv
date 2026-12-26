// The typesetter's entry: layPage(part, rows, rules, metrics) → Page, pure, called in every state. A part is the page's whole
// problem: every flow its page reads, each member's facts on arXiv's page (Placed), the paper's faces and \lineskip; the rows are
// the translation package's Results by unit id. Composed over what the gate's runner proves member by member: the wait check
// (waitOf: rows not in while more may come, before any work), each member's reading and tokens (read.ts readMember over the row's
// pieces made from the member's stated facts, rowPieces: no Units object), its faces (B.cover: a face not loaded is waited for, a
// character no served face holds leaves it `served`, but one of an element's text or of the label drawn anew, which the
// original's ink draws instead: unservedOf), its setting (adapt.ts: U.blocks, U.decor, U.params, its flow's shared
// rows), every flow laid and each pass page filled (layPagePrepared: L8-L11, a flow that throws its own; a table's cells each
// laid by its own row and held or settled by group where one cannot be drawn, S.table.groups: the header, each column, the cells
// spanning the same columns; a flow's size tie's members at one size), and the members as drawn (D.display). The reader's leave
// (Rules.leave: the unit kinds it shows untranslated) leaves a member of such a kind the original's (`left`), nothing of it
// off and no row of it waited for. A babel name is set on its own (S.names over the part, nameOf), or, bound by the part to the
// member after it in its flow, as that member's lead (lay/lead.ts). Each member's boxes on both panes (Laid.lit, lay/lit.ts: by
// sentence where its row's sentences are found on both, Placed.words placing them on A; else whole) and the page's links as drawn (Page.links, lay/links.ts: moved with their pieces, else at
// A's boxes). A figure text is set by S.figures over the part (lay/figures.ts: one laid line of its translation where it
// fits, a turned one's along its run, its items' `dir`), one of a part that states no text of its own (Placed.plain: a part
// made before) read as before. A CJK cell's bands are read over the rules its own Room.band states. A member's groups are turned
// off on a page only where it has them there (groupsOn: the add-on wraps each page's ink apart), each page its own: a
// member laid across a page break turns off on the other page none of the groups of this one. A
// theorem-like head is drawn in the target's word (U.label's headLabelInTarget): the rules' (Rules.heads), else the paper's own
// name unit's row (ownNamesOf over Part.paper.names); a reference cleveref or \autoref generates, and a citation's note,
// with its names in the target's (U.rename: Rules.refs, babel's names, the paper's own).
import { type Box, type Ink, LINE_FLAG, type OutPiece, type Part, type Placed, toggleKind } from '@readarxiv/format'
import { cover } from '../breaker/cover.ts'
import { faceOf, ownSmallCapsOf } from '../breaker/faces.ts'
import { fitMeasure, fontString } from '../breaker/measure.ts'
import type { Face, Token } from '../breaker/tokens.ts'
import { type NameRow, nameScriptRuns, runsWidth, setNameOf } from '../shared/names.ts'
import { ownNamesOf } from '../unit/rename.ts'
import type { Layout, Tokens } from '../fit/types.ts'
import type { Item, Laid, Metrics, OnLine, Page, Rows, Rules, Unlaid } from '../types.ts'
import { inkLines } from '../emit/display.ts'
import { adapt, labelOwnRow, rectOf, rowLinesOf, sharedPaper } from './adapt.ts'
import { WHITE, cropInks, pageInks } from './clips.ts'
import type { FlowMember } from './flow.ts'
import { figuresOf } from './figures.ts'
import { keptBefore, type Lead, ledBy, type NameWord } from './lead.ts'
import { withExtents } from './extent.ts'
import { type LinkFate, type LinkOwner, linksOf } from './links.ts'
import { inFrame, inkOfLine, litLaid, litOfA, pageBoxOf, runBoxOfA, widened } from './lit.ts'
import { type CellTie, layPagePrepared, type UnitLay } from './page.ts'
import { type TableGroup, tableGroups } from '../shared/table-groups.ts'
import { carriedOf, tokenBand, tokenBox } from '../emit/sentences.ts'
import { CJK, cjkClassRe } from '../breaker/script.ts'
import { measured, paperOf, readMember, rowPieces, tstyleOf } from './read.ts'
import { namedRows } from './named.ts'
import { drawsName, ownRowOf, waitOf } from './wait.ts'
import { type ParasStated, paraPieces, type V0Piece } from '../unit/breaks.ts'

/** what a caller may ask of a lay besides its Page. A head's names are no option: the target's are the rules' (Rules.heads),
 *  the paper's own its name units' rows (Part.paper.names, ownNamesOf), so that every caller lays one page alike */
type EntryOptions = {
  /** where given, what became of each of the part's links (lay/links.ts LinkFate, by its index): the gate's count */
  linkFates?: LinkFate[]
  /** where given, every member begun on a pass page of the call, as laid and filled (lay/page.ts UnitLay), a member of a pass
   *  page with no line on this one too: the cross-lay check's (I6, every page's lay that runs a pass lays its units alike) */
  lays?: UnitLay[]
}

const LABEL_KEPT = 4

/**
 * The groups member `m` has on page `page`, as the add-on wraps them (format's groupName `axt:<ord>.<page>.<t|e|l>`, one of each
 * a page): its text where a line of it stands, its elements where one's ink is, its label where its box is. A Page turns off
 * nothing else there: a group the document does not hold leaves the whole member the original's (the reader's held()), and a
 * member laid across a page break turned off on one page the groups of the other (2608.16117v1-de p4's t11, its
 * p3 element drawn on p4; 2608.25210v2-zh p10's t196, its label on p9)
 */
function groupsOn(m: Placed, page: number): number {
  return (
    (m.lines.some((l) => l[0] === page) ? 1 : 0) |
    (m.els?.some(([, e]) => e.ink.some((k) => k[0] === page)) ? 2 : 0) |
    (m.label?.ink[0] === page ? LABEL_KEPT : 0)
  )
}

/** each crop a member's layout draws, on any of its pages: the page its ink is cut from, whether it is an element's (its
 *  piece) or its label's (D.display's crop: `k` its element, none its label), and the member whose label it is where another
 *  member's (`of`: a label no line opens with, drawn at the end of the member before, flow.ts) */
function cutsOf(L: Layout | undefined): { page: number; el: boolean; of?: number }[] {
  const out: { page: number; el: boolean; of?: number }[] = []
  for (const line of L?.lines ?? [])
    for (const it of line.items) {
      const c = (it.t as { crop?: { page: number; k?: number; of?: number } }).crop
      if (c) out.push({ page: c.page, el: c.k !== undefined, ...(typeof c.of === 'number' ? { of: c.of } : {}) })
    }
  return out
}

/**
 * A CJK cell's rules as U.params' cellBands reads them, [x0, y0, x1, y1] each, on the page of its first line: the rule over its
 * lines and the rule under them, which its own Room.band states (the clear band between them), across its lines. Its own alone:
 * a cell's single line widened into its row (U.decor's widen) spans its neighbours, whose bands' edges stand over and under no
 * line of its (1706.03762v7 p8's t94 capped at 0.897 by its row's other cells, 2602.23285v2 p7's t58 at 0.615).
 * A band edge is no rule of its where no rule stands on that side (Room.bandOpen: 1 under, 2 over; the band states the line's
 * own bottom or top there) or where the rule reaches into its line's own glyphs: the edge over its first line under their top,
 * the edge under its last line over their bottom, both as the part states them (Line's top and bottom: the PDF's ink, as the
 * rule's edges are): a rule through a line's own glyphs' band is none of its own (the same top and bottom: 2610.21880v1 p2's
 * tightly set table, its \hline 0.01 under t15's glyphs' top, cap 1 where the band read as its rules gave 0.817; t22's under
 * its glyphs' bottom, 0.897 where the band gave 0.827). cellBands reads those rules over the cell's own rectangle, never widened
 */
function bandRulesOf(m: Placed): (page: number) => number[] | undefined {
  const band = m.room.band
  // (its own lines, those whose ink is not kept: the band's, Room.band's bandOf)
  const own = m.lines.filter((l) => !(l[9] & LINE_FLAG.KEPT))
  const first = own[0],
    last = own.at(-1)
  if (!band || !first || !last) return () => undefined
  const x0 = Math.min(...own.map((l) => l[2])),
    x1 = Math.max(...own.map((l) => l[3]))
  const rules: number[] = []
  if (m.room.bandOpen !== 2 && band[1] >= first[5]) rules.push(x0, band[1], x1, band[1])
  if (m.room.bandOpen !== 1 && band[0] <= last[6]) rules.push(x0, band[0], x1, band[0])
  return (pg) => (pg === first[0] && rules.length ? rules : undefined)
}

/**
 * Whether a member of a table's group, not set before its lay, holds its group the original's: only one that spans columns or
 * rows (its box is the others' too). A cell that cannot be set — unlocated, the wrap cannot hide it, its row failed (a Row not
 * ok: refused, unavailable, …), unproven, a face it lacks, an error — is the original's by itself, as a paragraph is, the rest
 * of its group laid (docs/PDF-READER.md §18.72: a cell is judged as body text is, and a group drawn whole or not at all
 * would let one unfit reply take back a whole table). One never to be translated holds nothing either: no text of its own,
 * a kind the reader leaves, or no row with every row in (`none`)
 */
const holdsTable = (spanning: boolean) => spanning

/** a member's row content, or why it has none to be set from: a unit the paper keeps as it is (Unit.kept: an algorithm's body,
 *  code set in one pitch, a text that holds no ordinary word, only the paper's own names, or one its tables' names blocks keep:
 *  PDF-READER §18.72, the engine's) has none whatever row is given of it (one stored before the unit was kept), never
 *  translated: `kept`, told apart from a row that did not come by the rows' end (`none`) */
function contentOf(m: Placed, rows: Rows): OutPiece[] | Unlaid {
  if (m.why) return m.why
  if (typeof m.text !== 'string') return m.kind === 'name' ? 'name' : 'kind'
  if (rows.kept?.(m.text)) return 'kept'
  const row = rows.get(m.text)
  if (!row) return 'none'
  if (!row.ok) return row.why.kind
  return row.content
}

/**
 * S.table.groups over the part: each table's cells by group (the tie's cells by their stated grid places, Placed.cell; a table
 * that states none one group), for the hold and the settle (holdsTable, settleTies). No group is decided by what its cells say:
 * which cells are language is the engine's (Unit.kept, PDF-READER §18.72), and no column is kept whole by how many of its
 * cells a translator gave back as they went
 */
function tableGroupsOf(part: Part): Map<NonNullable<Part['ties']>[number], TableGroup[] | null> {
  const byOrd = new Map(part.flows.flat().map((m) => [m.ord, m]))
  const groups = new Map<NonNullable<Part['ties']>[number], TableGroup[] | null>()
  for (const t of part.ties ?? [])
    if (t.rule === 'cells')
      groups.set(
        t,
        tableGroups(t.cells, (o) => byOrd.get(o)?.cell),
      )
  return groups
}

/**
 * S.names over the part: a babel name drawn on its own, in the target's word, at its size, weight and
 * slant, its left edge kept or, centred, its centre, shrunk into the room on its line to the last floor at most. Its facts are
 * the part's: its Word, its own text (Placed.plain), Style (its case: the text's capitals, Style.upper, never faked small
 * capitals), its line, its column (the line's measure) and Room.side, the next ink either side (a glyph's edge a quarter of its
 * size clear, as nameRoom reads a character's). A name the part binds to the member after it in its flow (Placed.bound:
 * amsthm's "Proof.") leads that member: its word and style handed on (`lead`), not drawn by itself here
 */
export function nameOf(
  m: Placed,
  leads: boolean,
  rules: Rules,
  metrics: Metrics,
  paper: ReturnType<typeof paperOf>,
): { laid: Laid['lines'] } | { lead: NameWord } | { why: Unlaid } | { wait: [string, string][] } {
  const word = m.text as Exclude<Placed['text'], string>
  const l = m.lines[0]
  if (!l || m.lines.length !== 1) return { why: 'name' }
  const size = m.style.size
  const nm: NameRow = {
    occurrence: m.ord,
    key: word.name,
    page: l[0],
    x0: l[2],
    baseline: l[4],
    x1: l[3],
    top: l[5],
    bottom: l[6],
    size,
    font: 0,
    centred: m.align === 'c',
    // (the class's case change: Word.caps, or the text's capitals the part states (Style.upper, which faked small capitals
    // never are: S.names sets those in its word's own case, in small capitals))
    capitals: !!word.caps || (!!m.style.upper && !m.style.sc),
    unit: leads ? m.ord : -1,
    glue: 0,
    counter: 0,
    cx0: l[7],
    cx1: l[8],
  }
  const side = m.room.side
  const room = () => {
    const left = !side ? l[7] : side[0] === l[7] ? side[0] : side[0] + 0.25 * size
    const right = !side ? l[8] : side[1] === l[8] ? side[1] : side[1] - 0.25 * size
    return { left: Math.min(left, l[2]), right: Math.max(right, l[3]) }
  }
  const color = m.style.fill ? `#${m.style.fill.toString(16).padStart(6, '0')}` : undefined
  const st = { ...tstyleOf(m.style, paper.designs), ...(m.style.sc ? { caps: true } : {}), ...(color ? { color } : {}) }
  // (its label: the number TeX set right before it on its line (the wrap's `n<occ>.l`, 2610.20967v1's "9. REFERENCES"), drawn as its crop
  // before the word, the original's distance between their starts kept: where the name is centred the line is laid whole, as TeX
  // centred it; kept at its left edge, the number where it stood. Drawn either way, its group off with the text's: a page whose
  // labels the add-on folded into the text's group hides it with the word)
  const lb =
    m.label && m.label.ink[0] === l[0] && (m.label.line ?? 0) === 0 && m.label.ink[3] <= l[2] + 0.1 ? m.label : null
  const before = lb ? l[2] - lb.ink[1] : 0
  const set = setNameOf({
    nm,
    own: { text: m.plain ?? '', counter: word.counter?.[0] ?? '', size, small: !!m.style.sc, st, chars: [] },
    room,
    to: rules.target,
    labels: rules.labels,
    serif: paper.designs.serif,
    P: rules.set as never,
    faceOf: (s, cls) => faceOf(paper.roles, s, cls),
    ownSmallCaps: ownSmallCapsOf,
    metrics,
    shown: !m.why,
    before,
  })
  if (set.wait) return { wait: set.wait }
  if (set.lead) return { lead: { text: set.lead.text, st: set.lead.st } }
  const d = set.drawn
  if (!d) return { why: set.rec.why === 'unfit' ? 'unfit' : set.rec.why === 'served' ? ('served' as Unlaid) : 'name' }
  if (lb?.style.fill === WHITE) return { why: 'unproven' as Unlaid }
  const items: Item[] = []
  let x = d.x
  const x0 = lb ? d.x - before : d.x
  if (lb) items.push({ s: `${lb.num?.[0] ?? ''}${lb.punct?.[0] ?? ''}`, x: x0, src: lb.ink, k: 1, piece: 'label' })
  const fill = typeof d.color === 'string' ? Number.parseInt(d.color.slice(1), 16) : undefined
  for (const r of d.runs) {
    const f = r.face ?? d.face
    const face = fontString(f, 100)
    // (an oblique face's slant, a CJK face's synthetic italic: the run skewed, as D.display's)
    const slant = f?.oblique ? { skew: 1 as const, slant: f.oblique } : {}
    items.push({ s: r.s, x, face, size: d.size * r.k, ...(fill !== undefined ? { fill } : {}), ...slant })
    x += (metrics.advance(face, 100, r.s) / 100) * r.k * d.size
  }
  return { laid: [[d.baseline, x0, x, items]] }
}

/** a label on a line of its own (Label with no `line`: IEEEtran's "TABLE I" above its caption): its relabel `row.text` laid as a
 *  row of its own on the label's baseline, at its size, in its runs by script (a name's: nameScriptRuns), set as TeX set that
 *  line against its measure (Label.align): centred on the label's middle, from its start, or to its end. Nothing else of its
 *  member moves: no line of the member's leads with it. None where a face it needs is never ready: `unheld` where a character
 *  of it is one no served face holds (Metrics.holds), not a face lost for now */
function labelRowOf(
  lb: NonNullable<Placed['label']>,
  row: { text: string; st: Parameters<typeof faceOf>[1] },
  faceFor: (st: Parameters<typeof faceOf>[1], cls: 'cjk' | 'latin') => ReturnType<typeof faceOf>,
  to: string,
  R: Rules['set'],
  metrics: Metrics,
): { line: Laid['lines'][number] | null; unheld?: true } | { wait: [string, string][] } {
  const drawn = nameScriptRuns(
    row.text,
    (cls) => faceFor(row.st, cls),
    to,
    !!(R as { cjkQuotes?: boolean }).cjkQuotes,
    ownSmallCapsOf,
  )
  const c = cover(drawn.runs.map((q) => ({ s: q.s, face: q.face })) as never, metrics)
  if ('wait' in c) return { wait: c.wait }
  if (!c.ok)
    return drawn.runs.some((q) => metrics.holds?.(fontString(q.face ?? drawn.face, 100), q.s) === false)
      ? { line: null, unheld: true }
      : { line: null }
  const size = lb.style.size
  const w = runsWidth(drawn, metrics) * size
  const x0 = lb.align === 'r' ? lb.ink[3] - w : lb.align === 'c' ? (lb.ink[1] + lb.ink[3]) / 2 - w / 2 : lb.ink[1]
  const fill = typeof row.st.color === 'string' ? Number.parseInt(row.st.color.slice(1), 16) : undefined
  const items: Item[] = []
  let x = x0
  for (const r of drawn.runs) {
    const f = r.face ?? drawn.face
    const face = fontString(f, 100)
    items.push({ s: r.s, x, face, size: size * r.k, ...(fill !== undefined ? { fill } : {}) })
    x += (metrics.advance(face, 100, r.s) / 100) * r.k * size
  }
  return { line: [lb.ink[5], x0, x, items] }
}

/** what of a member's tokens B.cover found no served face for that the original's own ink can stand for: the row's pieces
 *  whose text the reading draws as the page's text (their tokens' `k`; each token's text asked of its face alone, as B.cover
 *  asks a run's), and the label drawn anew (`label`). A character of the translation's own text is in neither; nor is one a
 *  served face holds whose slice is lost for now (Metrics.holds: `ready` says 'never' for both), whose unit the lost faces'
 *  path leaves the original's until it is back; a host that states no `holds` has none */
function unservedOf(tokens: Tokens, metrics: Metrics): { inked: Set<number>; label: boolean } {
  const inked = new Set<number>()
  let label = false
  for (const t of tokens as readonly Token[]) {
    const face = t.face as (Face & { ids?: unknown }) | undefined
    if (!face?.ids || !t.s || metrics.holds?.(fontString(face, 100), t.s) !== false) continue
    if (t.label) label = true
    else if (t.ph !== undefined && t.k !== undefined) inked.add(t.k)
  }
  return { inked, label }
}

/** layPage: page `part.page` laid from its part and the target's rows */
export function layPage(part: Part, given: Rows, rules: Rules, metrics: Metrics, o: EntryOptions = {}): Page {
  // (each laid member's extent, the union of what it draws on the page as the painter draws it: lay/extent.ts, read by the
  // reader's previews; stated once every member stands where it is drawn, a frame's turned onto the page)
  const page = framedPage(part, given, rules, metrics, o)
  return { ...page, members: withExtents(page.members, metrics) }
}
/** layPage's page before the extents: its flows, and its frames turned onto it */
function framedPage(part: Part, given: Rows, rules: Rules, metrics: Metrics, o: EntryOptions): Page {
  const flat = layFlows(part, given, rules, metrics, o)
  if (!part.frames?.length) return flat
  // (the units TeX set turned, by turn (Part.frames, docs/PDF-READER.md §18.113): each frame laid as a part's flows are, in its
  // own coordinates (the page turned back), by every rule of the lay; then each laid line stated from its origin on the page
  // along the turn, as a figure text's turned line is (Laid.lines: its items' `dir`, their places along it from x0), its boxes
  // and rules with their lines (OnLine `at`, `dir`), and lit in the frame, which is the turned run's frame (Laid.lit `dir`): the
  // reader draws, lights and selects it through the turn)
  // (and each frame's links: the annotations its members own (Link.owner), their boxes in the frame, laid with them as a part's
  // are, moved with their pieces or left at their boxes, then turned back onto the page: a box left where it was is the
  // annotation's own on A. The level lay leaves them at their boxes, owners it does not lay: those of its are dropped)
  const framed = new Set<number>()
  const subs = part.frames.map((f) => {
    const { frames: _f, links: _l, ties: _t, ...rest } = part
    const ords = new Set(f.flows.flat().map((m) => m.ord))
    for (const n of ords) framed.add(n)
    const own = (part.links ?? []).flatMap((l, i) => (l.owner && ords.has(l.owner[0]) ? [{ l, i }] : []))
    const inFrame = own.map(({ l }) => ({ ...l, box: boxInFrame(l.box, f.dir) }))
    const fates: LinkFate[] = []
    const sub = layFlows(
      { ...rest, flows: f.flows, ...(f.ties ? { ties: f.ties } : {}), ...(inFrame.length ? { links: inFrame } : {}) },
      given,
      rules,
      metrics,
      { ...o, linkFates: o.linkFates ? fates : undefined },
    )
    if (o.linkFates)
      own.forEach(({ i }, k) => {
        if (fates[k]) o.linkFates![i] = fates[k]
      })
    const links = sub.links.map((l): Page['links'][number] => {
      const at = inFrame.findIndex((x) => x.box.every((v, k) => v === l[0][k]))
      return [at >= 0 ? own[at]!.l.box : boxOnPage(l[0], f.dir), ...l.slice(1)] as Page['links'][number]
    })
    return { sub, dir: f.dir, links }
  })
  const members = [...flat.members]
  for (const { sub, dir } of subs) for (const m of sub.members) members.push(turnedOf(m, dir))
  const rows = [...new Set([...flat.wait.rows, ...subs.flatMap((s) => s.sub.wait.rows)])]
  // (each face waited for once, for every character its flows and its frames lack: kept by the face alone, the last list stood
  // for it and the others' characters were asked by the lay after, a wait each)
  const faces = new Map<string, Set<string>>()
  for (const [face, s] of [...flat.wait.faces, ...subs.flatMap((x) => x.sub.wait.faces)]) {
    const has = faces.get(face) ?? faces.set(face, new Set()).get(face)!
    for (const ch of s) has.add(ch)
  }
  // (the page's every piece's ink on the pages its crops are cut from, level and framed alike, on the page: a crop laid in a
  // frame is cut clear of a level piece's ink as of another frame's, and a level one of theirs)
  const cropPages = new Set(
    members.flatMap((m) =>
      m.state === 'laid' ? m.lines.flatMap((l) => l[3].flatMap((it) => ('src' in it ? [it.src[0]] : []))) : [],
    ),
  )
  const inks = cropPages.size ? pageInks(part, cropPages) : []
  return {
    ...flat,
    wait: { rows, faces: [...faces].map(([face, s]): [string, string] => [face, [...s].join('')]) },
    members: rows.length ? members.map((m) => ({ ...m, state: 'waiting' as const, off: 0, lines: [] })) : members,
    links: [...flat.links.filter((l) => l[2] === undefined || !framed.has(l[2])), ...subs.flatMap((s) => s.links)],
    ...(inks.length ? { inks } : {}),
  }
}
/** a box of the page in the frame of direction (ux, uy) (the page's (x, y) at (ux x + uy y, -uy x + ux y)): the box of its four
 *  corners turned back */
function boxInFrame(b: readonly number[], [ux, uy]: readonly [number, number]): [number, number, number, number] {
  const c = [
    [b[0]!, b[1]!],
    [b[2]!, b[1]!],
    [b[0]!, b[3]!],
    [b[2]!, b[3]!],
  ].map(([x, y]) => [ux * x! + uy * y!, -uy * x! + ux * y!] as const)
  return [
    Math.min(...c.map((q) => q[0])),
    Math.min(...c.map((q) => q[1])),
    Math.max(...c.map((q) => q[0])),
    Math.max(...c.map((q) => q[1])),
  ]
}
/** a box of the frame of direction (ux, uy) on the page: the box of its four corners turned by it */
function boxOnPage(b: readonly number[], [ux, uy]: readonly [number, number]): [number, number, number, number] {
  return boxInFrame(b, [ux, -uy])
}
/** a member laid in a frame of direction (ux, uy) stated on its page: each line from its origin there (the frame's (x0, y)
 *  turned by the frame's direction), its items' places along it and their `dir`; each of its boxes and rules with its line, from
 *  that line's origin turned (`at`, the same turn of the same point), its places along the line and across it kept, and its
 *  `dir` (OnLine): every thing it draws stands on the page through this one turn; its lit in the frame, the turned run's */
function turnedOf(m: Laid, [ux, uy]: [number, number]): Laid {
  const dir: [number, number] = [ux, uy]
  // (a point of the frame on the page)
  const on = (x: number, y: number): [number, number] => [ux * x - uy * y, uy * x + ux * y]
  const drawn = <T extends OnLine>(r: T): T => {
    const [px, py] = on(r.at[0], r.at[1])
    return {
      ...r,
      x0: px + (r.x0 - r.at[0]),
      y0: py + (r.y0 - r.at[1]),
      x1: px + (r.x1 - r.at[0]),
      y1: py + (r.y1 - r.at[1]),
      at: [px, py],
      dir,
    }
  }
  return {
    ...m,
    frame: dir,
    lines: m.lines.map(([y, x0, x1, items]) => {
      const [px, py] = on(x0, y)
      return [py, px, px + (x1 - x0), items.map((it) => ({ ...it, x: px + (it.x - x0), dir }))] as Laid['lines'][number]
    }),
    ...(m.rules ? { rules: m.rules.map(drawn) } : {}),
    ...(m.boxes ? { boxes: m.boxes.map(drawn) } : {}),
    lit: { ...m.lit, dir },
  }
}
/** a part's flows laid (layPage's, its frames aside) */
function layFlows(part: Part, given: Rows, rules: Rules, metrics: Metrics, o: EntryOptions = {}): Page {
  const page = part.page
  const members = part.flows.flat()
  // (the kinds the reader leaves the original's: its "what to translate", Rules.leave)
  const leave = new Set(rules.leave)
  // (a unit naming a person of the author block elsewhere laid with the block's translation of the name where the names
  // toggle shows the block: one person, one translation, docs/PDF-READER.md §19.15, named.ts)
  const rows = namedRows(part, given, leave)
  // (what the page waits for read off the rows as they came: a named unit's own row in, its variant's and the block's not)
  const waiting = waitOf(part, given, leave)
  const waitAll = (faces: [string, string][]): Page => ({
    page,
    wait: { rows: waiting, faces },
    members: members.map((m) => ({
      ord: m.ord,
      page,
      state: 'waiting',
      off: 0,
      lines: [],
      lit: litOfA(m, page),
    })),
    // (the page is the original's while it waits: every link at A's box, as for a member not laid; no run is measured)
    links: linksOf(part, page, new Map(), () => 0, o.linkFates),
  })
  if (waiting.length) return waitAll([])
  const R = rules.set
  const measure = fitMeasure(metrics)
  const paper = {
    ...paperOf(part.paper.faces.fonts, rules.target, rules.cjkFaces as never),
    bases: part.paper.bases === 1,
  }
  // (the free paper two members share on one baseline, each its half: two authors side by side; a cell widens by its own side)
  const shared = sharedPaper(part.flows, page)
  // (the lines of TeX's several members share whole, set centred or flush right: each laid as one run, lay/flow.ts)
  // (a flush-left line too, the lay's alone: §18.60)
  const rowLines = rowLinesOf(part.flows, { left: true })
  const lineskip = (part.paper.lineskip as [number, number] | undefined) ?? null
  // (a theorem-like head's word where the target's packages name none: the paper's own name unit's translation, PDF-READER
  // §19.14; read when a member that can draw it asks, its page waiting for its paper's names, wait.ts)
  const ownNames = ownNamesOf(part.paper.names, rows)
  // (each table's groups, for the hold and the settle below)
  const tableGroupsOfPart = tableGroupsOf(part)
  const state = new Map<number, Unlaid>()
  // (the members never to be translated: no text of their own, or of a kind the reader leaves; they hold no tie)
  const unmeant = new Set<number>()
  const faces: [string, string][] = []
  const prepared = new Map<number, FlowMember>()
  const relabelled = new Set<number>()
  // (the pages on which each member's elements are drawn otherwise than kept where they stand, a crop or text in the translation:
  // an element's, its ink's pages; this page's turns its elements' group off here, another's says where a link of an element the
  // translation moves across the page break stays, lay/links.ts)
  const movedOn = new Map<number, Set<number>>()
  // (the elements each member's reading keeps where they stand (U.elements' kept, in place): their ink and their links stay)
  const keptIn = new Map<number, Set<string>>()
  // (each member read, its faces asked and only then measured: the reading takes no width, B.cover asks Metrics' readiness
  // first, so that a face not loaded is waited for and never measured; `relabels`, its label its own laying's to take, as
  // its adapter reads it)
  const read = new Map<
    number,
    {
      rd: ReturnType<typeof readMember>
      pieces: readonly V0Piece[]
      tokens: Tokens
      relabels: boolean
      paras?: ParasStated
    }
  >()
  // (each laid member's label on a line of its own: its relabel's row, labelRowOf)
  const labelRows = new Map<number, Laid['lines'][number]>()
  // (a babel name's: S.names over the part, nameOf)
  const names = new Map<number, Laid['lines']>()
  // (a name the part binds to the member after it (Placed.bound): that member's lead where its word is drawn with it (lay/lead.ts
  // ledBy), else the original's before it (keptBefore); by the member it leads. `boundTo`: each name drawn as a lead, its member)
  const leadFor = new Map<number, { name: Placed; word: NameWord | null }>()
  const boundTo = new Map<number, number>()
  // (each member as it is set: one led by a name with the name and the joint its label, one after a name kept pinned by it)
  const setAs = new Map<number, Placed>()
  // (the figure texts: set by S.figures, never read as paragraphs. One of a part made before the prepare stated its own text
  // (Placed.plain) is read as a paragraph is: S.figures, its source unknown, would redraw a label its translation leaves as
  // it was)
  const figs: Placed[] = []
  for (const flow of part.flows)
    for (let k = 0; k < flow.length; k++) {
      const m = flow[k]!
      if (leave.has(toggleKind(m))) {
        state.set(m.ord, 'left')
        unmeant.add(m.ord)
        // (a name left the original's before the member the part binds it to: that member set after it, pinned by it, as after
        // any name kept (keptBefore: its follower could otherwise widen over the name))
        const next = m.kind === 'name' && m.bound ? flow[k + 1] : undefined
        if (next && next.kind !== 'name') leadFor.set(next.ord, { name: m, word: null })
        continue
      }
      if (m.kind === 'figure' && typeof m.plain === 'string') {
        figs.push(m)
        continue
      }
      if (m.kind === 'name' && typeof m.text !== 'string') {
        unmeant.add(m.ord)
        // (bound: set only with the member after it, which its part holds; none there, it stays the original's with it)
        const next = m.bound ? flow[k + 1] : undefined
        if (m.bound && (!next || next.kind === 'name')) {
          state.set(m.ord, 'bound')
          continue
        }
        if (m.why) {
          state.set(m.ord, m.why)
          if (next) leadFor.set(next.ord, { name: m, word: null })
          continue
        }
        const n = nameOf(m, !!next, rules, metrics, paper)
        if ('wait' in n) faces.push(...n.wait)
        else if ('why' in n) state.set(m.ord, n.why)
        else if ('lead' in n) {
          leadFor.set(next!.ord, { name: m, word: n.lead })
          state.set(m.ord, 'bound')
        } else names.set(m.ord, n.laid)
        if (next && !('lead' in n)) leadFor.set(next.ord, { name: m, word: null })
        continue
      }
      const content = contentOf(m, rows)
      if (typeof content === 'string') {
        state.set(m.ord, content)
        if (!m.why && (typeof m.text !== 'string' || content === 'none' || content === 'kept')) unmeant.add(m.ord)
        continue
      }
      // (led by a name: its lead drawn anew with it, or the name kept the original's before it)
      const ld = leadFor.get(m.ord)
      const led: { m: Placed; lead: Lead } | null = ld?.word ? ledBy(ld.name, m, ld.word, paper.designs) : null
      const mm = led ? led.m : ld ? keptBefore(ld.name, m) : m
      if (ld) {
        if (!led && ld.word) state.set(ld.name.ord, 'name')
        setAs.set(m.ord, mm)
        // (after a name kept, two members stay the original's whole with it, the cases a name kept is not followed by its
        // member laid. One whose label the add-on folded into its text's group (LABEL_KEPT: never led, ledBy): the label
        // would go off with that text and nothing draw it. One set centred or flush right whose label stands on its lines
        // (none on a row of its own, labelOwnRow): a line set by its middle or by its end has no place after a prefix that
        // stays)
        const byWidth = !labelOwnRow(m.label) && (m.align === 'c' || m.align === 'r')
        if (!led && m.label && ((m.fixed ?? 0) & LABEL_KEPT || byWidth)) {
          state.set(m.ord, 'name')
          continue
        }
      }
      // (its label its own laying's to take, the one decision its reading and its adapter follow (Reading.relabels): drawn
      // anew by its reading, carried to a centred line's start or moved as a heading's number onto its last line (U.decor).
      // Never after a name: led, the label is the lead's; kept, it stays the original's with the name, in its own group, what
      // TeX set before the member's text whole as it stood. Drawn anew by the member's reading it stood apart from the name,
      // after ink that stays between the two or short of a glyph its parts do not name; taken by its adapter, it was cut out
      // of the original's and set away from the name, 17.93 pt under it on 2608.02661v1 p25's heading where a probe took the
      // word's face away)
      const relabels = !!mm.label && !((mm.fixed ?? 0) & LABEL_KEPT) && !ld
      // (its paragraph points cut into its row where a sentence start pairs with them, Placed.paras: unit/breaks.ts paraPieces;
      // a named unit's sentences in its own projection, named.ts)
      const row = typeof m.text === 'string' ? rows.get(m.text) : undefined
      const { pieces, paras } = paraPieces(mm, rowPieces(mm, content), row?.ok ? row.sentences : undefined)
      // (read, its faces asked, measured; its label on a line of its own laid as a row of its own (labelRowOf), its faces waited
      // for as the tokens' are. Where a character no served face holds (B.cover's `served`; by the catalogue, Metrics.holds) is
      // one the reading draws anew of the original's own glyphs, that piece is drawn as the original's ink, as TeX set it: an
      // element's text (a paper's macro TeX set as a symbol in a face we serve none of, pifont's \ding) as its ink's crop
      // (U.elements' `inked`), the label drawn anew, in the line or as its row, kept where it stands; every such piece found in
      // one reading, the tokens and the row asked together, and read again so once. One in the translation's own text, in an
      // element of no ink, or in a face lost for now leaves the member the original's, `served`, as the faces' rule has it
      // (docs/PDF-READER.md §18), the lost faces' path laying it again once its face is back)
      const take = (
        relabel: boolean,
        inked: ReadonlySet<number>,
      ):
        | { rd: ReturnType<typeof readMember>; tokens: Tokens; labelLine: Laid['lines'][number] | null }
        | { state: Unlaid }
        | { wait: Page['wait']['faces'] }
        | { unserved: { inked: Set<number>; label: boolean } }
        | { unled: true } => {
        let rd: ReturnType<typeof readMember>
        try {
          rd = readMember({
            m: mm,
            unit: { kind: m.kind, ...(m.title ? { title: true } : {}), state: 'whole', pieces },
            rects: mm.lines.map((l) => rectOf(l, mm)),
            to: rules.target,
            P: R as never,
            paper,
            labels: {
              words: rules.labels,
              captions: rules.captions,
              heads: rules.heads,
              names: drawsName(m) ? ownNames : null,
            },
            refs: rules.refs,
            relabels: relabel,
            lead: led?.lead ?? null,
            shown: Number.POSITIVE_INFINITY,
            ...(inked.size ? { inked } : {}),
          })
        } catch (e) {
          if (e instanceof RangeError) throw e
          return { state: 'error' }
        }
        if (rd.unproven >= 0) return { state: 'unproven' as Unlaid }
        const c = cover(rd.tokens as never, metrics)
        if ('wait' in c) return { wait: c.wait }
        // (a name's lead read first, its every piece in the face its token is set in, the word's as much as a mark's or the
        // joint's: a character of it that no face will give, held by none or its slice lost, is the name's to keep, not the
        // member's to stay the original's for)
        const own = led ? (rd.tokens as readonly Token[]).filter((t) => t.label) : []
        if ('why' in cover(own, metrics)) return { unled: true }
        // (what of its tokens the original's ink can stand for; none: the original's, its row not asked)
        const u = c.ok ? { inked: new Set<number>(), label: false } : unservedOf(rd.tokens, metrics)
        if (!c.ok && !u.inked.size && !u.label) return { unserved: u }
        const lr =
          rd.labelRow && mm.label
            ? labelRowOf(mm.label, rd.labelRow, (st, cls) => faceOf(paper.roles, st, cls), rules.target, R, metrics)
            : null
        if (lr && 'wait' in lr) return { wait: lr.wait }
        if (!c.ok || (lr && !lr.line)) return { unserved: { inked: u.inked, label: u.label || !!lr?.unheld } }
        let tokens: Tokens
        try {
          tokens = measured(rd.tokens as Tokens, metrics)
        } catch (e) {
          if (e instanceof RangeError) throw e
          return { state: 'error' }
        }
        return { rd, tokens, labelLine: lr?.line ?? null }
      }
      let got = take(relabels, new Set())
      if ('unserved' in got && (got.unserved.inked.size || (got.unserved.label && relabels)))
        got = take(relabels && !got.unserved.label, got.unserved.inked)
      // (the lead not served: the name kept for it, as one of no word, and the member read again after it)
      if ('unled' in got) {
        state.set(ld!.name.ord, 'served' as Unlaid)
        leadFor.set(m.ord, { name: ld!.name, word: null })
        k--
        continue
      }
      if (led) boundTo.set(ld!.name.ord, m.ord)
      if ('wait' in got) {
        faces.push(...got.wait)
        continue
      }
      if ('state' in got || 'unserved' in got) {
        state.set(m.ord, 'state' in got ? got.state : ('served' as Unlaid))
        continue
      }
      if (got.labelLine) labelRows.set(m.ord, got.labelLine)
      read.set(m.ord, { rd: got.rd, pieces, tokens: got.tokens, relabels, ...(paras ? { paras } : {}) })
    }
  // (the figure texts, S.figures over the part, each at the size its own width needs: a face not loaded waited for as any)
  const fig = figuresOf(part, figs, rows, { paper, R, metrics, to: rules.target })
  faces.push(...fig.wait)
  for (const [ord, w] of fig.why) state.set(ord, w)
  // (one state per call: a face not loaded leaves the whole page waiting, as a row not in does)
  if (faces.length) return waitAll(faces)
  // (each read member's setting, its flow taken from its end: a run-in head's follower is open only where the follower is set,
  // so that no head runs over the row of a member left the original's (the reader's leave, a row failed, unproven): the
  // follower's row in and the follower left, the head would be drawn over its original text)
  // (a name in a flow is no row for the member beside it: the member it leads is set with it, or after it kept)
  const besideOf = (x: Placed | undefined) => (!x || x.kind === 'name' ? null : (setAs.get(x.ord) ?? x))
  const adaptAt = (flow: readonly Placed[], k: number, open: boolean): void => {
    const m = setAs.get(flow[k]!.ord) ?? flow[k]!
    const r = read.get(m.ord)
    if (!r) return
    const { rd, pieces, tokens } = r
    const after = besideOf(flow[k + 1])
    const got = adapt({
      m,
      before: besideOf(flow[k - 1]),
      after,
      afterOpen: open && !!after,
      R,
      measure,
      patterns: rules.hyph as never,
      rulesOf: bandRulesOf(m),
      lineskip,
      reading: {
        tokens,
        labelDrawn: rd.labelDrawn,
        relabels: r.relabels,
        lead: rd.lead,
        cjkSize: rd.cjkSize,
        referenced: rd.referenced,
        breaks: rd.breaks,
        own: true,
      },
      ...(shared.has(m.ord) ? { shared: shared.get(m.ord)! } : {}),
      ...(rowLines.has(m.ord) ? { line: rowLines.get(m.ord)! } : {}),
      to: rules.target,
    })
    if ('stop' in got) {
      state.set(m.ord, 'kind')
      return
    }
    if (rd.labelDrawn !== null) relabelled.add(m.ord)
    // (its elements' group hidden on a page where one with ink there, no display, is not kept where it stands; an element
    // kept in place by the part (El.keep) is in no group)
    const els = new Map(m.els ?? [])
    const inPlace = new Set<string>()
    for (const [q, res] of rd.resolutions) {
      const p = pieces[q] as { t: string; k?: number } | undefined
      const e = p?.t === 'ph' || p?.t === 'nested' ? els.get(String(p.k)) : undefined
      if (e && (res.mode === 'kept' || res.inPlace)) inPlace.add(String(p!.k))
      if (!e || e.keep || e.kind === 'display' || res.mode === 'kept' || res.inPlace) continue
      for (const x of e.ink) movedOn.set(m.ord, (movedOn.get(m.ord) ?? new Set<number>()).add(x[0]))
    }
    keptIn.set(m.ord, inPlace)
    prepared.set(m.ord, got.member)
  }
  for (const flow of part.flows)
    for (let k = flow.length - 1; k >= 0; k--) {
      const next = flow[k + 1]
      adaptAt(flow, k, !!next && prepared.has(next.ord))
    }
  // (each table group alone: a cell not set before its lay is the original's by itself, but one that spans (holdsTable), which
  // leaves every cell of its group the original's, the set ones 'cells'; the others are decided by their lays, over the cells
  // set, settleTies withholding a cell its lay refused alone, its group where that cell spans (a group on two pages laid like any
  // other; a cell left out of the flows and its tie handed whole, settleTies skips the group). A table whose cells state no grid
  // place is one group)
  const inPart = new Set(members.map((m) => m.ord))
  const cellOf = new Map(members.map((m) => [m.ord, m.cell]))
  const held = new Set<number>()
  const cellTies: CellTie[] = []
  for (const t of part.ties ?? []) {
    if (t.rule !== 'cells') continue
    // (a cell whose box is the others' too: one the tie states spanning, or one its grid place spans columns)
    const spanning = new Set([...(t.spanning ?? []), ...t.cells.flat().filter((o) => (cellOf.get(o)?.[2] ?? 1) > 1)])
    for (const g of tableGroupsOfPart.get(t) ?? [{ cells: t.cells }]) {
      const cells = g.cells.flat()
      const holds = cells.some((o) => state.has(o) && !unmeant.has(o) && holdsTable(spanning.has(o)))
      if (holds) {
        for (const o of cells) {
          held.add(o)
          if (!state.has(o) && prepared.has(o)) state.set(o, 'cells')
        }
        continue
      }
      // (a tie naming a member its part does not hold is no tie of this page's: handed whole, settleTies decides nothing of it)
      const spans = cells.filter((o) => spanning.has(o))
      cellTies.push({
        rule: 'cells',
        cells: cells.every((o) => inPart.has(o)) ? cells.filter((o) => prepared.has(o)) : cells,
        ...(spans.length ? { spanning: spans } : {}),
      })
    }
  }
  // (a head whose follower's table is held runs over no row of it either)
  for (const flow of part.flows)
    flow.forEach((m, k) => {
      const next = flow[k + 1]
      if (next && held.has(next.ord) && prepared.get(m.ord)?.follower?.open && !held.has(m.ord)) adaptAt(flow, k, false)
    })
  // (each flow cut where a member is not set: the one after it starts where TeX set it, as after a member left the original's)
  const flows: FlowMember[][] = []
  for (const flow of part.flows) {
    let cur: FlowMember[] = []
    for (const m of flow) {
      const p = held.has(m.ord) ? undefined : prepared.get(m.ord)
      if (!p) {
        if (cur.length) flows.push(cur)
        cur = []
        continue
      }
      cur.push(cur.length ? p : { ...p, rowStart: undefined })
    }
    if (cur.length) flows.push(cur)
  }
  // (a flow's size tie, one paragraph of TeX's at one scale. A figure's set, which the part states as a size tie too (the
  // figure reading's sets), is read for no size: each of its texts at what its own width needs, a label S.figures sets and one
  // the paragraph path lays (an element, lines joined, a label) alike (docs/PDF-READER.md §19.12, §18.54). A size tie
  // holding a figure text is a figure's set: no figure text joins a flow)
  const figureOrds = new Set(members.filter((m) => m.kind === 'figure').map((m) => m.ord))
  const ties = [
    ...cellTies,
    ...(part.ties ?? []).flatMap((t) =>
      t.rule === 'size' && !t.ords.some((o) => figureOrds.has(o)) ? [{ rule: 'size' as const, ords: t.ords }] : [],
    ),
  ]
  const laid = layPagePrepared(page, flows, ties, R)
  o.lays?.push(...laid.passed)
  const byOrd = new Map(laid.members.map((x) => [x.ord, x]))
  // (each label drawn in another member's layout, by its owner: the pages its crop is cut from)
  const carriedLabels = new Map<number, Set<number>>()
  for (const x of laid.members)
    for (const c of cutsOf(x.lay?.layout))
      if (c.of !== undefined) carriedLabels.set(c.of, (carriedLabels.get(c.of) ?? new Set()).add(c.page))
  // (each label carried to the end of the name before (a label no line opens with, flow.ts), by its owner: its drawn box on this
  // page, on the holder's line, as ink (its line's baseline), lit with its owner on the right (litLaid's `carried`))
  const carriedTo = new Map<number, Ink[]>()
  for (const x of laid.members) {
    const L = x.lay?.layout
    for (const line of L?.lines ?? []) {
      if (line.page !== page) continue
      for (const it of line.items) {
        const of = carriedOf(it)
        const b = of !== undefined && of !== x.ord ? tokenBox(it, line, L!) : null
        if (b) carriedTo.set(of!, [...(carriedTo.get(of!) ?? []), [page, b.l, b.bottom, b.r, b.top, line.baseline]])
      }
    }
  }
  // (each label on a line of its own drawn as a row of its own (labelRowOf), by its owner: lit with its first sentence on the
  // right as its label's ink is on A, a carried label's way; its band a token's, tokenBand, over each run)
  for (const [ord, [y, x0, x1, items]] of labelRows) {
    const m = part.flows.flat().find((x) => x.ord === ord)
    if (m?.label?.ink[0] !== page) continue
    let top = y,
      bottom = y
    for (const it of items) {
      if (!('face' in it)) continue
      const b = tokenBand({ cls: CJK.test(it.s) ? 'cjk' : 'latin', face: { size: 1 } }, { f: it.size }, y)
      top = Math.max(top, b.top, b.bottom)
      bottom = Math.min(bottom, b.top, b.bottom)
    }
    carriedTo.set(ord, [...(carriedTo.get(ord) ?? []), [page, x0, bottom, x1, top, y]])
  }
  // (each name drawn as a lead, by the member it leads: its ink on A lit with that member's)
  const leadOf = new Map<number, Placed>()
  for (const m of members) {
    const to = boundTo.get(m.ord)
    if (to !== undefined) leadOf.set(to, m)
  }
  // (the members laid on the page with their layouts, and those drawn whole on lines of their own: the owners whose links are
  // drawn with them)
  const owners = new Map<number, LinkOwner>()
  // (every laid line inked: a CJK run of no fill of its own in CJK_INK, docs/PDF-READER.md §11.8; display.ts inkLines)
  const cjkClass = cjkClassRe(!!(R as { cjkQuotes?: boolean }).cjkQuotes)
  const inked = (lines: Laid['lines']): Laid['lines'] => inkLines(lines, cjkClass)
  const out: Laid[] = members.map((m) => {
    // (a figure text drawn: its translation on its line, its text group off; its links over its line, a turned one's over the
    // page's box of it)
    const fl = fig.laid.get(m.ord)
    if (fl) {
      const off = groupsOn(m, page) & 1
      owners.set(m.ord, { m, off, drawn: fl.map((l) => (m.dir ? pageBoxOf(nameBox(l), m.dir) : nameBox(l))) })
      return { ord: m.ord, page, state: 'laid', off, lines: inked(fl), lit: litOfFigure(m, page, fl) }
    }
    // (a name drawn on its own: its word on its line, its text group off; its label's too where its crop is drawn with it, but
    // on a page whose labels the add-on folded into the text's (Placed.fixed): hidden with the word, its crop drawn all the same)
    const nl = names.get(m.ord)
    if (nl) {
      const here = m.lines[0]![0] === page
      const moved = nl.some((l) => l[3].some((it) => 'src' in it && it.piece === 'label'))
      const off = groupsOn(m, page) & (moved ? 1 | LABEL_KEPT : 1) & ~(m.fixed ?? 0)
      owners.set(m.ord, { m, off, drawn: here ? nl.map(nameBox) : [] })
      return {
        ord: m.ord,
        page,
        state: 'laid',
        off,
        lines: here ? inked(nl) : [],
        // (its label with it, the first sentence's: on A where TeX set it, as drawn where it stays the original's (its crop drawn
        // with the word is on the word's line); 2610.20967v1 p5's "9." before its name, in no box on A)
        lit: here
          ? {
              left: [widened([boxOfA(m.lines[0]!)], m.label ? [m.label.ink] : [], page)],
              right: [widened(nl.map(nameBox), m.label && !(off & LABEL_KEPT) ? [m.label.ink] : [], page)],
              own: [],
            }
          : litOfA(m, page),
      }
    }
    // (a name drawn as its member's lead: its text off where that member is laid, both the original's where it is not; lit with
    // the member it leads)
    const to = boundTo.get(m.ord)
    if (to !== undefined) {
      const with_ = (byOrd.get(to)?.state ?? state.get(to)) === 'laid'
      // (its word drawn among its member's lines, no box of its own: its links where its text is off dropped)
      if (with_) owners.set(m.ord, { m, off: groupsOn(m, page) & 1, drawn: [] })
      return {
        ord: m.ord,
        page,
        state: with_ ? 'laid' : 'bound',
        off: with_ ? groupsOn(m, page) & 1 : 0,
        lines: [],
        lit: with_ ? { left: [], right: [], own: [] } : litOfA(m, page),
      }
    }
    const x = byOrd.get(m.ord)
    const st = x?.state ?? state.get(m.ord) ?? 'none'
    const ownRow = st === 'laid' && m.label?.ink[0] === page ? labelRows.get(m.ord) : undefined
    const lines = inked([
      ...(ownRow ? [ownRow] : []),
      ...(x?.lines ?? []).map(([y, x0, x1, items]) => [y, x0, x1, items as unknown as Item[]] as Laid['lines'][number]),
    ])
    // (its groups turned off, each only where it has it on a page (groupsOn): its text where laid, its elements where one with
    // ink there is drawn otherwise than kept where it stands (a crop cut from that page, on a line of either page, or text in the
    // translation), its label where it is drawn anew or carried as a crop; this page's its `off`, another's what
    // its links of that page read)
    const layout = x?.lay?.layout
    // (its own crops: another's label drawn at its end is that member's)
    const allCuts = cutsOf(layout).filter((c) => c.of === undefined || c.of === m.ord)
    const offOn = (q: number) => {
      const cuts = allCuts.filter((c) => c.page === q)
      return (
        (st !== 'laid'
          ? 0
          : 1 |
            (movedOn.get(m.ord)?.has(q) || cuts.some((c) => c.el) ? 2 : 0) |
            (relabelled.has(m.ord) || cuts.some((c) => !c.el) || carriedLabels.get(m.ord)?.has(q) ? LABEL_KEPT : 0)) &
        groupsOn(m, q) &
        ~(m.fixed ?? 0)
      )
    }
    const off = offOn(page)
    const kept = keptIn.get(m.ord) ?? new Set<string>()
    const pieces = read.get(m.ord)?.pieces
    // (its row's sentences, where its translator cut them: the panes light by sentence where both find every start, lit.ts. Of a
    // member set from its row alone: one the prepare, the toggles or the paper leave the original's whatever the rows reads none,
    // as its page waits for none, ownRowOf)
    const own = ownRowOf(m, rows, leave)
    const row = own === null ? undefined : rows.get(own)
    const sentences = row?.ok ? row.sentences : undefined
    if (st === 'laid' && layout && pieces)
      owners.set(m.ord, {
        m,
        layout,
        off,
        offOn,
        kept,
        elOf: (k) => {
          const p = pieces[k] as { t: string; k?: number } | undefined
          return p && (p.t === 'ph' || p.t === 'nested') && p.k !== undefined ? String(p.k) : null
        },
      })
    return {
      ord: m.ord,
      page,
      state: st,
      off,
      ...(x?.fit ? { fit: x.fit } : {}),
      ...(x?.evened ? { evened: x.evened } : {}),
      ...(x?.tie ? { tie: x.tie } : {}),
      // (what became of the paragraph points its part states, where it is laid: unit/breaks.ts paraPieces)
      ...(st === 'laid' && read.get(m.ord)?.paras ? { paras: read.get(m.ord)!.paras! } : {}),
      lines,
      ...(st === 'laid' && x?.rules ? { rules: x.rules } : {}),
      ...(st === 'laid' && x?.boxes ? { boxes: x.boxes } : {}),
      lit:
        st === 'laid'
          ? litLaid(m, page, layout, {
              off,
              kept,
              lead: leadOf.get(m.ord) ?? null,
              by: pieces ? { sentences, pieces } : undefined,
              carried: carriedTo.get(m.ord) ?? [],
            })
          : litOfA(m, page, sentences?.src),
    }
  })
  // (a figure text lit on its own lines' band alone, laid or not: Laid.lit's `band`; a level one of one line inside its
  // container where the part states one, its band cut to the closed shape's edge over its baseline (Room.over) and the stroke's
  // depth under it (Room.under): docs/PDF-READER.md §17.9. An edge the part states at or under the baseline is no container
  // round the text's glyphs: its band is not cut there (2501.14787v1 p41's "minimum", Room.over -0.57, lit none of its text once
  // the width-only fit drew it, F41))
  members.forEach((m, i) => {
    if (m.kind !== 'figure') return
    const o = out[i] as Laid
    const one = m.lines.length === 1 && !o.lit.dir ? m.lines[0]! : null
    const top = one && m.room.over !== undefined && m.room.over > 0 ? one[4] + m.room.over : Number.POSITIVE_INFINITY
    const bottom = one && m.room.under !== undefined ? one[4] - m.room.under : Number.NEGATIVE_INFINITY
    const inside = (b: Box): Box => {
      const y0 = Math.max(b[1], bottom),
        y1 = Math.min(b[3], top)
      return y1 > y0 ? [b[0], y0, b[2], y1] : b
    }
    const cut = (per: Box[][]) =>
      Number.isFinite(top) || Number.isFinite(bottom) ? per.map((bs) => bs.map(inside)) : per
    out[i] = { ...o, lit: { ...o.lit, left: cut(o.lit.left), right: cut(o.lit.right), band: true } }
  })
  // (each crop's own ink and the page's every piece's, the reader's to cut by)
  const cut = cropInks(out, part)
  return {
    page,
    wait: { rows: [], faces: [] },
    members: cut.members,
    links: linksOf(part, page, owners, measure.w100, o.linkFates),
    ...(cut.inks.length ? { inks: cut.inks } : {}),
  }
}

/** a name's line on A as a box: its ink across, its fonts' boxes up and down */
const boxOfA = (l: Placed['lines'][number]): [number, number, number, number] => {
  const k = inkOfLine(l)
  return [k[1], k[2], k[3], k[4]]
}
/** a name's or a figure text's drawn line as a box: its runs across, each run's band at its size (D.sentences' tokenBand: a CJK
 *  run's em box); a turned line's (its items' `dir`) in its run's frame (Laid.lit's `dir`): from its origin along it, that band
 *  across it */
const nameBox = ([y, x0, x1, items]: Laid['lines'][number]): [number, number, number, number] => {
  let bottom = y,
    top = y
  for (const it of items) {
    if (!('size' in it)) continue
    const b = tokenBand({ cls: CJK.test(it.s) ? 'cjk' : 'latin' }, { f: it.size }, y)
    bottom = Math.min(bottom, b.bottom)
    top = Math.max(top, b.top)
  }
  const dir = items[0] && 'dir' in items[0] ? items[0].dir : undefined
  if (!dir) return [x0, bottom, x1, top]
  const [s, t] = inFrame(dir, x0, y)
  return [s, t + bottom - y, s + x1 - x0, t + top - y]
}
/** a figure text drawn: on A its line, as drawn its laid line; a turned one's both in its run's frame, lit turned with it (its
 *  run's box on A, its line along it as drawn) */
function litOfFigure(m: Placed, page: number, fl: Laid['lines']): Laid['lit'] {
  const run = runBoxOfA(m, page)
  const right = fl.map(nameBox)
  if (run && m.dir) return { left: [[run]], right: [right], own: [], dir: m.dir }
  return { left: [[boxOfA(m.lines[0]!)]], right: [m.dir ? right.map((b) => pageBoxOf(b, m.dir!)) : right], own: [] }
}
