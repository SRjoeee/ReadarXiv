// lab/typeset/parity/rulings.mjs: the owner's rulings on the display gate's classes of difference, as the gate reads them. On
// 2026-11-12 the owner looked at one example of each class of difference the gate still read as worse (the review page
// display-classes.zh.html, three crops a class: the original, today's, v2's) and gave a verdict on each. A ruling here is a class
// stated by a condition the gate measures on the page, never a list of pages or units: the next paper's page of the same kind is
// judged the same way, and a page that only looks like it stays worse. Each entry names the class, the condition in words and in
// code (`holds`), his words as he wrote them, the date and the example he saw. A difference worse by its measure that a ruling's
// condition holds for is `covered` (its measure's reading kept: `nearer` today, `worse` false, `covered` the ruling's id): the
// sheet lists it apart from the differences no ruling covers, and the gate passes only when no page is worse outside his rulings.
// T2 is his answer of the same day on the readiness page (`seen`). No floor is widened: a bound a condition needs is a measure's
// own noise floor (verdict.mjs NEAR), the engine's own grain (SIZE_STEP), a fact the page states, or a number in his own words. What
// the page states beside a covered difference (L2's cause, S4's steps) is reported (`coveredSays`), never a condition.
import { rulesFor, scriptOf } from '../../../packages/typeset/src/rules-for.ts'
import { floatMember, leadOf } from '../../../packages/typeset/src/unit/params.ts'
import { inkedLine, NEAR } from './verdict.mjs'
import { OVER_MIN, SIZE_STEP } from './fidelity.mjs'

/** the date of the owner's verdicts, and the page he gave them on */
export const DATE = '2026-11-12'
export const SEEN = 'verification/display-classes.zh.html (lab-data refactor-2026-11); his verdicts: verification/owner-comments-display-classes-2026-11-12.json'
/** his general words, on the second class's card: the limits of one size a page and a fixed leading are not set, what counts is
 *  that the eye sees no clear difference of size or leading */
export const GENERAL =
  '是否要完全做到“一页一个字号”，或者行距一定要固定，这些限制我们可以不设。只要肉眼看起来字号和行距没有明显的差别，就是 OK 的。'

const r2 = (v) => Math.round(v * 100) / 100
/** his verdict on each class ruled here, as he gave it */
const ACCEPTED = '可以接受'
/** a position's noise floor at a size (anchor, align, gap, frame: a tenth of the size, a point at least) */
const posFloor = (size) => Math.max(NEAR.positionMin, NEAR.position * (size || 10))
const shareOf = (s) => (s?.size && s?.osize ? s.size / s.osize : null)
const atOriginal = (s) => {
  const k = shareOf(s)
  return k !== null && Math.abs(k - 1) <= NEAR.size
}
/** the CJK opening marks, whose advance's blank half stands before their ink (verdict.mjs OPENING) */
const OPENING = /[\u3008\u300a\u300c\u300e\u3010\u3014\u3016\u3018\u301a\u301d\u2018\u201c\uff08\uff3b\uff5b\uff5f]/

/**
 * The rows a side draws a unit in on the page, by baseline: its drawn lines (a line of crops' stand-ins alone has one too, today's
 * SVG), and its crops, each on the baseline of the original line its source stands on, moved as the crop is (a crop is drawn
 * rigidly: its offset from its source is its line's). One row a baseline within half the size. `id` the side's id of the unit
 * (today's ord, v2's part ord), `ol` the original's lines of the unit (the part's, [page, -, x0, x1, baseline, top, bottom, …])
 */
export function rowsOf(drawn, crops, id, ol, size) {
  const ys = []
  for (const u of drawn ?? []) if (u.id === id) for (const l of u.lines ?? []) if (!l.rot && Number.isFinite(l.y)) ys.push(l.y)
  for (const c of crops ?? []) {
    if (c[0] !== id || c.length < 11 || c[7] === null || c[7] === undefined) continue
    const held = (l) => Math.min(c[9], l[4] + 0.8 * (l[10] ?? size)) - Math.max(c[7], l[4] - 0.2 * (l[10] ?? size))
    const on = (ol ?? []).filter((l) => l[0] === c[10])
    if (!on.length) continue
    const l = on.reduce((a, b) => (held(b) > held(a) ? b : a))
    if (held(l) <= 0) continue
    ys.push(l[4] + (c[2] - c[7]))
  }
  ys.sort((a, b) => b - a)
  const rows = []
  for (const y of ys) if (!rows.length || rows.at(-1) - y > 0.5 * size) rows.push(y)
  return rows
}
/** the leading of rows (baselines, top first): the least gap between two consecutive ones, none for one row */
export function pitchOf(rows) {
  let p = null
  for (let i = 1; i < rows.length; i++) {
    const g = rows[i - 1] - rows[i]
    if (p === null || g < p) p = g
  }
  return p
}

/** a `line-count` difference of a unit v2 sets in exactly one line fewer than today's on the page, both at most the original's
 *  count, v2 at the original's size; with each side's rows and the paragraph's leading, or null. A count read over the pages a
 *  unit spans (verdict.mjs linesPass, `pages`) is no count on the page: every ruling on a line count is stated on the page */
function lineFewer(d, x) {
  if (d.flag !== 'line-count' || !d.unit || d.pages) return null
  const t = d.today?.value,
    v = d.v2?.value,
    o = d.original
  if (![t, v, o].every(Number.isFinite) || t - v !== 1 || v >= o || t > o) return null
  const u = x.unit(d)
  if (!u?.sides?.today || !u.sides.v2 || u.part === null || u.part === undefined || !atOriginal(u.sides.v2)) return null
  const size = u.sides.v2.osize
  const all = x.member(u.part)?.lines ?? []
  const ol = all.filter((l) => l[0] === x.n)
  const tr = rowsOf(x.rec.today?.units, x.rec.today?.crops, Number(u.key.slice(1)), all, size)
  const vr = rowsOf(x.rec.v2?.units, x.rec.v2?.crops, u.part, all, size)
  if (!tr.length || !vr.length) return null
  const orow = ol.map((l) => l[4]).sort((a, b) => b - a)
  return { u, size, tr, vr, orow, tEnd: tr.at(-1), vEnd: vr.at(-1), tPitch: pitchOf(tr), vPitch: pitchOf(vr), oPitch: pitchOf(orow) }
}

/** the harness's own pairing of a drawn line with a lay's line: one page, baselines within this (the baseline's reader tool: each
 *  laid line's SVG text found so); no bound of a ruling's own */
const PAIRED = 0.05
/**
 * Where TODAY's drawing of a unit ends a line before a boundary between runs inside a word: the line's place and text, or null.
 * Read from today's two dumps, never from v2's lay. The breaker's hyphen: today's copy puts a space after a Latin line's last
 * word unless that word is hyphenated (today's layer2.mjs:4691-4693), so in today's reader dump (baseline/reader, each drawn
 * line's text) a line ending in "-" with no space after it ends in the breaker's hyphen, and a hard hyphen there reads "- ".
 * The boundary: today's tap ledger (baseline/tap, the walk's trace, read by the gate already for its tables) states each line's
 * block (X.cut's `layoutLines`, the drawn lines in X.walk's and S.fill.page's `lines`: [page, baseline, x0, x1, mode, block,
 * items]) and each block's `after` (X.cut's `walkedBlocks`: the kept regions TeX set before it), so a line before a boundary is
 * one whose next line stands on a block after more of them. The two are joined by page and baseline as the harness pairs them
 * (PAIRED). `lines` the unit's lines in the reader dump, `slots` its slots in the ledger ({ by, round, value }). Both dumps are
 * today's side, which C1 freezes before the old engine goes (the reader dumps and the tap), so the fact stays readable after the
 * cut-over
 */
export function cutBeforeBoundary(lines, slots) {
  for (const s of slots ?? []) {
    if (s.by !== 'X.cut') continue
    const blocks = s.value?.walkedBlocks ?? []
    const after = (b) => Number(blocks[b]?.after ?? 0)
    const laid = [s, ...(slots ?? []).filter((q) => q.round === s.round && (q.by === 'X.walk' || q.by === 'S.fill.page'))]
    for (const q of laid) {
      const ls = q.value?.layoutLines ?? q.value?.lines ?? []
      for (let k = 0; k + 1 < ls.length; k++) {
        const l = ls[k],
          n = ls[k + 1]
        if (!Array.isArray(l) || !Array.isArray(n) || !(after(n[5]) > after(l[5]))) continue
        const d = (lines ?? []).find((x) => x.page === l[0] && Math.abs(x.baseline - l[1]) <= PAIRED)
        if (d && typeof d.text === 'string' && d.text.endsWith('-')) return { page: d.page, baseline: d.baseline, text: d.text }
      }
    }
  }
  return null
}

/** a side's size exactly one fit step under the original's (to the hundredth) */
const oneStepOf = (v) => !!v?.osize && Math.abs(v.size - (1 - SIZE_STEP) * v.osize) <= 0.01 + 1e-9
/**
 * TRS's size, a member's or a size tie's (the measure's `tie <key>, <key>`): each member on the page one step under the original,
 * whole, and its step one an evening of the page's fill took, as the lay states it: its own `evened` names the size step, or it
 * states a `tie` (PDF-READER §18.64: laid at its tie's one size) whose member `by`, the one whose own need set it, states an
 * evening by the size step at one step under its original. The member whose statement covers it (its own part's ord, or `by`),
 * or null where any member's is not covered
 */
function tieStep(d, x) {
  const keys = d.unit.startsWith('tie ') ? d.unit.slice(4).split(', ') : [d.unit.split(' ')[0]]
  let at = null
  for (const key of keys) {
    const u = x.p.units?.find((w) => w.key === key)
    if (!u?.sides?.v2 || u.part === null || u.part === undefined || !x.whole(key) || !oneStepOf(u.sides.v2)) return null
    const m = x.laid(u.part)
    const by = m?.evened?.by?.includes('size') ? u.part : m?.tie?.by
    if (by === undefined || by === null) return null
    if (by !== u.part) {
      // (the member that set it: its statement on this page, read as its own would be; where it begins on another page, its
      // own page's statement, its drawn size its fit's against the part's)
      const o = x.p.units?.find((w) => w.part === by)
      const om = x.laid(by) ?? Object.values(x.v2.pages ?? {}).flatMap((pg) => pg.members ?? []).find((q) => q.ord === by)
      const ov = o?.sides?.v2 ?? (om?.fit && { size: om.fit.size, osize: x.member(by)?.style?.size })
      if (!om?.evened?.by?.includes('size') || !oneStepOf(ov) || (o && !x.whole(o.key))) return null
    }
    at ??= by
  }
  return at
}

/** whether v2 draws member `ord` as the original on the page: not laid, no group of it turned off, no line of v2's text drawn of
 *  it, so its ink stays where TeX set it at its size (T1, T4, T5) */
function drawnAsOriginal(ord, x) {
  const m = x.laid(ord)
  const drawn = (x.rec.v2?.units ?? []).some((u) => u.id === ord && u.lines.some((l) => l.n > 0))
  return !!m && m.state !== 'laid' && !(m.off ?? 0) && !(m.lines?.length ?? 0) && !drawn
}

/** CT, CU: the rule a cell v2 leaves the original's is kept as written by (PDF-READER §18.72): its Page member `kept`, the prepare
 *  stating its unit kept by R1 (`words`), R2 (`paperNames`) or a names block of the paper's tables (R4, `namesBlock`), v2.mjs's
 *  lists by member ord; null for any other cell */
function keptAsWrittenBy(ord, x) {
  if (ord === null || ord === undefined || x.member(ord)?.kind !== 'cell' || x.laid(ord)?.state !== 'kept') return null
  return ['words', 'paperNames', 'namesBlock'].find((k) => (x.v2[k] ?? []).includes(ord)) ?? null
}
const keptAsWrittenCell = (ord, x) => keptAsWrittenBy(ord, x) !== null

/**
 * The rulings, in the order a difference is tried against them (the first whose condition holds covers it). `holds(d, x)`: d a
 * difference worse by its measure, x the page's context (rulingsPass). An entry with no `holds` is a class he accepted that no
 * condition of the page tells from a fault that merely resembles it: listed, never applied, its pages left worse
 */
export const RULINGS = [
  {
    id: 'TRS',
    title: "a tight paragraph the page's fill evened with the fit's own knobs (its tracking, TeX's room under it, one size step)",
    verdict: '采用',
    date: DATE,
    seen: 'verification/even-page.zh.html, its first rule (TRS); his verdict 17:25, verification/owner-comments-even-page-2026-11-12.json; the rule as built: PDF-READER §18.57 (rebuild/even-page)',
    words: '看起来调整过之后挺舒服。只是你说的有 13 页会出现反效果，因为我不太了解会是什么样子，所以你来帮我判断一下，我们到底应该怎么做。\n计算量多 4.8% 可以接受，段落字号小一级也不是问题，只要用户感受不到就行。',
    example: '1810.04805v2-zh p3, 2602.23285v2-ja p15 (the pages of his look)',
    condition:
      "what the lay states, never an inference from the geometry: v2's Page member states the unit evened (`evened`: `by` the knobs the page's fill took, in the order taken, of `track`, `room`, `size`, `foot`; `lines` its line count on the page at its fitted layout, before them; the fill keeps an evening only where every frame of the unit then stands in the page's band). size: evened by `size`, at exactly one fit step under the original's size (to the hundredth), the unit whole; a member of a size tie (the measure's `tie` difference, or one member's) where every member on the page is one step under the original, whole, and states the step itself or a `tie` (laid at its tie's one size, PDF-READER §18.64) whose member `by`, the one whose own need set it, states that evening by `size` one step under its original. line-count: evened, its count against today's other by no more than the knobs changed it, the same way (v2's count before them is today's or nearer it), at the original's size or, evened by `size`, one step under it, the unit whole. A unit one step small, or a line count other, that the lay did not even is judged as before",
    holds(d, x) {
      if (!d.unit) return false
      if (d.flag === 'size') return tieStep(d, x) !== null
      const u = x.unit(d)
      const v = u?.sides?.v2
      if (!v || u.part === null || u.part === undefined || !x.whole(u.key)) return false
      const ev = x.laid(u.part)?.evened
      if (!ev?.by?.length) return false
      const knobs = ev.by
      const oneStep = oneStepOf(v)
      if (d.flag !== 'line-count' || d.pages) return false
      const t = d.today?.value,
        n = d.v2?.value
      if (![t, n, ev.lines].every(Number.isFinite) || n === t) return false
      const sized = knobs.includes('size') ? oneStep : atOriginal(v)
      return sized && Math.sign(n - t) === Math.sign(n - ev.lines) && Math.abs(n - t) <= Math.abs(n - ev.lines)
    },
    says(d, x) {
      const by = d.flag === 'size' ? tieStep(d, x) : null
      const ev = x.laid(by ?? x.unit(d).part).evened
      const tied = by !== null && (d.unit.startsWith('tie ') || by !== x.unit(d).part)
      return `${tied ? `its size tie at the step of its member ${by}, ` : ''}evened by ${ev.by.join(' + ')}; ${ev.lines} lines on this page before`
    },
  },
  {
    id: 'Fm',
    title: "a column's last tight paragraph past TeX's text block bottom, as deep as its band needs",
    verdict: '采用',
    date: DATE,
    seen: 'verification/even-page.zh.html, its second rule (Fm); his verdict 17:25, verification/owner-comments-even-page-2026-11-12.json; the rule as built: PDF-READER §18.57 (rebuild/even-page). It lifts, for this case, the bound of the ruling of 2026-11-09 the `block` measure reads',
    words: '挺好',
    example: '2602.23285v2-ja p15, 1706.03762v7-zh p2 (the pages of his look)',
    condition:
      "block: v2's Page member states the unit evened by `foot` (among `evened.by`) and the depth its lines took past TeX's text block bottom (`fit.over`: how far under it its lowest line stands where a state of its let it past, the foot's a line of its own pitch at most), and every line of the unit the block measure reads past TeX's room stands under that bottom by no more than that depth (within the bound's own precision, NEAR.room) and over the next ink's baseline by TeX's paragraph separation at least; the unit whole. A line past the bottom the lay does not state as the foot's, or nearer the next ink, is judged as before",
    holds(d, x) {
      if (d.flag !== 'block' || !d.unit) return false
      const u = x.unit(d)
      if (!u?.sides?.v2 || u.part === null || u.part === undefined || !x.whole(u.key)) return false
      const m = x.laid(u.part)
      const over = m?.fit?.over
      if (!m?.evened?.by?.includes('foot') || !Number.isFinite(over)) return false
      const lines = u.sides.v2.block ?? []
      return lines.length > 0 && lines.every((l) => l.below <= over + NEAR.room && (l.sep === null || l.toInk >= l.sep - NEAR.room))
    },
    says(d, x) {
      const u = x.unit(d)
      const over = x.laid(u.part).fit.over
      const lines = u.sides.v2.block
      return `${Math.max(...lines.map((l) => l.below))} pt under TeX's text block bottom (the lay's depth ${over}), ${Math.min(...lines.map((l) => l.toInk))} over the next ink (TeX's separation ${lines[0].sep ?? 'none'})`
    },
  },
  {
    id: 'L1',
    title: "a paragraph a line shorter than today's, in the height today's takes",
    verdict: ACCEPTED,
    date: DATE,
    words: null,
    example:
      "2610.21312v1-zh p1 t7: 9 lines at 9.96 pt (the original's size) against today's 10 at 10.16, the original's 13, both last baselines at 267.05; 1706.03762v7-zh p1 t8: 10 lines against 11, the original's 15, the last baselines 0.55 pt apart",
    condition:
      "line-count: v2 sets the unit in exactly one line fewer than today on the page (both at most the original's count), at the original's size (within the size floor), and its last row on the page stands within half a line of today's last row: the measure's own floor (half a line) read on the drawn extent, a line the smaller of the two sides' leadings there (the original's where neither draws two rows). The line fewer costs no height",
    holds(d, x) {
      const f = lineFewer(d, x)
      if (!f) return false
      const line = [f.tPitch, f.vPitch].filter((p) => p !== null).reduce((a, b) => Math.min(a, b), Number.POSITIVE_INFINITY)
      const l = Number.isFinite(line) ? line : f.oPitch
      return l !== null && Math.abs(f.vEnd - f.tEnd) <= l / 2
    },
  },
  {
    id: 'L2',
    title: "a paragraph a line shorter than today's, ending higher",
    verdict: ACCEPTED,
    date: DATE,
    words:
      '这其中你提到是不是要开放“一页一个字号”，以及行距是否必须全部固定。\n其实这并不是一个定死的项，我们最终想达到的目的是页面自然均匀。\n所以，是否要完全做到“一页一个字号”，或者行距一定要固定，这些限制我们可以不设。只要肉眼看起来字号和行距没有明显的差别，就是 OK 的。\n实际上，如果我们做了一些高级的设计和调整，用户看起来没有什么差别，但页面实际上更加自然均匀了，这也是没有问题的。',
    example:
      "2610.40645v1-ja p4 t13: 6 lines at 10.91 pt against today's and the original's 7 (today at 11.12), its last baseline 12.93 pt over theirs on a leading of 14.23; 2608.06701v1-zh p5 t132: 6 lines against today's 7 at the same size, 13 pt over today's last, the paragraph's 14 lines in all against today's 15",
    condition:
      "line-count: the look he judged, no cause asked: v2 sets the unit in exactly one line fewer than today on the page (both at most the original's count), at the original's size (within the size floor), its last row higher than today's by no more than one of its own lines (its leading on the page, else today's, else the original's, and the position floor): under a line left under it; and the unit whole (WHOLE: no measure that reads lost or changed content, `shown`, `elements`, `scripts`, `labels`, finds v2 farther on it on any of its pages). The cause the lanes traced is reported beside, never a condition: (1) today draws the unit larger than the original's by more than the size floor (its misread of TeX's justification as size); (2) the translation's punctuation rule: v2's own lay with no CJK line squeezed (v2.mjs `unsqueezed`) sets the unit, over its pages, in more lines than v2 and no fewer than today; else not read",
    holds(d, x) {
      const f = lineFewer(d, x)
      if (!f || !(f.vEnd > f.tEnd) || !x.whole(f.u.key)) return false
      const line = f.vPitch ?? f.tPitch ?? f.oPitch
      return line !== null && f.vEnd - f.tEnd <= line + posFloor(f.size)
    },
    says(d, x) {
      const f = lineFewer(d, x)
      const tShare = f && shareOf(f.u.sides.today)
      if (tShare !== null && tShare - 1 > NEAR.size) return `cause 1: today ${Math.round((tShare - 1) * 1000) / 10} % larger than the original`
      if (f && x.squeezeSaved(f.u)) return "cause 2: with no CJK line squeezed v2 sets today's count"
      return 'cause not read'
    },
  },
  {
    id: 'L1R',
    title: "a paragraph a line shorter than today's, the page's fill spreading it into the room TeX left under it",
    verdict: ACCEPTED,
    date: DATE,
    seen: "not judged on a card of its own: two looks he accepted composed, as the coordinator states the condition (design-display-2026-11-13, X4): L1 (a paragraph a line shorter than today's, in the height today takes) and TRS (a tight paragraph the page's fill evened by TeX's room, his verdict 17:25)",
    words: null,
    example:
      "2610.21312v1-zh p2 t17: 9 lines at the original's 9.96 pt against today's 10 at 10.16 (its fit's 9 before the evening), spread from 1.37 to 1.49 into TeX's room under it, its last line 9.09 pt under today's",
    condition:
      "line-count: v2 sets the unit in exactly one line fewer than today on the page (both at most the original's count), at the original's size (within the size floor), as L1 reads it; its count the fit's (v2's Page member states it evened, `evened.lines` its count before the knobs, the count it draws), evened by TeX's room alone (`evened.by` the room and nothing else: no knob moved its count); its lines inside TeX's room (the block measure: none past TeX's text block bottom beyond a stated borrow, or nearer the next ink than TeX's paragraph separation, on any of its pages); the unit whole (WHOLE). Where its last row stands against today's is not asked: the room's bound is TeX's",
    holds(d, x) {
      const f = lineFewer(d, x)
      if (!f || !x.whole(f.u.key) || x.pastV2.has(f.u.key)) return false
      const ev = x.laid(f.u.part)?.evened
      return ev?.by?.length === 1 && ev.by[0] === 'room' && ev.lines === d.v2.value
    },
    says(d, x) {
      const f = lineFewer(d, x)
      return `its last row ${r2(f.tEnd - f.vEnd)} pt under today's, in TeX's room`
    },
  },
  {
    id: 'L3',
    title: "a proof one line longer than today's, in the room under it",
    verdict: ACCEPTED,
    date: DATE,
    seen: "not judged on a card of its own: follows from two rulings of his, as the coordinator states it (2026-11-12): the borrow (README ruling 1 of 2026-11-08: a paragraph takes lines in the room TeX left under its lines before it shrinks, bounded by TeX's facts; default since 2026-11-12) and A1 (a last line of one character, accepted 2026-11-12, his words beside)",
    words: '看起来效果我都能接受，用当前最简洁最干净最长期好维护的方式去做就行',
    example:
      "2610.40645v1-ja p12 t80: a proof at the original's 10.91 pt in 5 lines where TeX and today set 4 (today at 10.57), its fifth line holding one character and its stop, 15.68 pt over the heading under it (TeX's separation 13.55)",
    condition:
      "line-count, a theorem (a proof): v2 sets it in exactly one line more than today, today on the original's count, v2 at the original's size (the size floor), v2's lines inside the room the borrow keeps (the block measure: none of the unit's past TeX's text block bottom beyond the depth the lay states it borrowed within the fit's bound, or nearer the next ink than TeX's paragraph separation, on any of its pages), the unit whole (WHOLE). Today's size is not asked (the coordinator's ruling of 2026-11-12: 2610.40645 p30, today 0.55 % under the original, is the look of p12). Reported beside, what today does there instead: its size against the original's, a line of its past TeX's measure, where its last line ends against TeX's end box",
    holds(d, x) {
      if (d.flag !== 'line-count' || !d.unit || d.pages) return false
      const t = d.today?.value,
        v = d.v2?.value
      if (![t, v, d.original].every(Number.isFinite) || v - t !== 1 || t !== d.original) return false
      const u = x.unit(d)
      return u?.kind === 'theorem' && !!u.sides?.today && atOriginal(u.sides.v2) && !x.pastV2.has(u.key) && x.whole(u.key)
    },
    says(d, x) {
      const u = x.unit(d)
      const tl = (x.rec.today?.units ?? []).filter((w) => w.id === Number(u.key.slice(1))).flatMap((w) => w.lines.filter((l) => !l.rot && l.n > 0 && l.x0 !== null))
      const last = tl.length ? tl.reduce((a, b) => (b.y < a.y ? b : a)) : null
      // (TeX's measure: the end of the unit's original lines on the page (the part's, [8]); today's line ending furthest past it,
      // past the bound's precision, NEAR.room)
      const ol = (x.member(u.part)?.lines ?? []).filter((l) => l[0] === x.n)
      const measure = ol.length ? Math.max(...ol.map((l) => l[8])) : null
      const far = measure === null || !tl.length ? null : tl.reduce((a, b) => (b.x1 > a.x1 ? b : a))
      const past = far && far.x1 - measure > NEAR.room ? `; today's line at ${far.y} ends at ${far.x1}, ${r2(far.x1 - measure)} pt past TeX's measure (${r2(measure)})` : ''
      // (TeX's end box: the source on arXiv's page of v2's crop of the unit's end mark, END_K -2, its crop margin of 0.4 off)
      const end = (x.rec.v2?.crops ?? []).find((c) => c[0] === u.part && String(c[5]) === '-2' && c[10] === x.n)
      let at = ''
      if (last && end) {
        const b0 = end[6] + 0.4,
          b1 = end[8] - 0.4
        at = last.x1 >= b1 ? `; today's last line ends at ${last.x1}, past TeX's end box (${r2(b0)}-${r2(b1)}): drawn over it` : last.x1 > b0 ? `; today's last line ends at ${last.x1}, ${r2(last.x1 - b0)} pt into TeX's end box (${r2(b0)}-${r2(b1)})` : `; today's last line ends at ${last.x1}, ${r2(b0 - last.x1)} pt before TeX's end box`
      }
      return `today ${u.sides.today.size} pt (${Math.round(shareOf(u.sides.today) * 1000) / 1000} of the original's)${past}${at}`
    },
  },
  {
    id: 'S1',
    title: "a figure's labels at their group's size",
    verdict: ACCEPTED,
    date: DATE,
    words: null,
    example:
      "1512.03385v1-zh p6, Figure 5's five \"relu\" labels (p523-p527): v2 translates all five at one size, 4.37 pt (the original's 5.46); today translates the two lowest, at 4.95, and leaves three the original's",
    condition:
      "size, a figure text: v2 lays it in a size tie of the part (a figure's set laid at one size, the owner's ruling of 2026-10-29) and draws every text of the tie translated, at one size (within the size floor), where today translates some of the tie's texts and not all: today holds no size of the group, v2 the one size all its texts fit at",
    holds(d, x) {
      if (d.flag !== 'size' || !d.unit || !(d.v2?.value < d.today?.value)) return false
      const key = d.unit.split(' ')[0]
      const ord = key.startsWith('p') ? Number(key.slice(1)) : x.unit(d)?.part
      if (!Number.isFinite(ord) || !/figure/.test(x.member(ord)?.kind ?? '')) return false
      const tie = (x.v2.facts?.[x.n]?.ties ?? []).find((t) => t.includes(ord))
      if (!tie || tie.length < 2) return false
      const sizes = tie.map((o) => {
        const ls = (x.rec.v2?.units ?? []).filter((u) => u.id === o).flatMap((u) => u.lines.filter((l) => l.n > 0))
        return ls.length ? ls.map((l) => l.size).sort((a, b) => a - b)[ls.length >> 1] : null
      })
      if (sizes.some((s) => s === null)) return false
      if (Math.max(...sizes) / Math.min(...sizes) - 1 > NEAR.size) return false
      const joined = tie.filter((o) => x.figurePairs.has(o)).length
      return joined >= 1 && joined < tie.length
    },
  },
  {
    id: 'S2',
    title: "a table cell's text smaller than today's, kept to its cell",
    verdict: ACCEPTED,
    date: DATE,
    words: null,
    example:
      "2608.04322v1-zh p10 t256: v2 at 6.10 pt, inside its cell's room and centred, where today keeps the original's 6.97 by running 9.99 pt past that room (12.98 past its own ink's width), 6.49 off its centre; 2602.23285v2-ja p18 t156: 6.48 against today's 6.66 (the original's 7.4), inside the room where today runs 0.49 past it",
    condition:
      "size, a cell: v2 draws it smaller than today, inside the cell's room (the frame measure's room: its own advances, widened half way to the glyph beside it where its text is clipped there at the floor, PDF-READER §18.13; v2's line past it by no more than the position floor) where today's runs further past that room, at the largest of the fit's steps whose text stands inside it (one step larger, its drawn line, scaled about where the cell aligns it, would stand past the room): the size given for room, never more than the room asks",
    holds(d, x) {
      if (d.flag !== 'size' || !d.unit || !(d.v2?.value < d.today?.value)) return false
      const u = x.unit(d)
      const t = u?.sides?.today,
        v = u?.sides?.v2
      if (u?.kind !== 'cell' || !u.room || !v?.osize || !(v.frame <= posFloor(v.osize)) || !(t?.frame > v.frame)) return false
      const ls = (x.rec.v2?.units ?? []).filter((w) => w.id === u.part).flatMap((w) => w.lines.filter((l) => !l.rot && l.n > 0 && l.x0 !== null))
      if (ls.length !== 1) return false
      const l = ls[0],
        w = (l.x1 - l.x0) * ((v.size + SIZE_STEP * v.osize) / v.size),
        [r0, r1] = u.room
      const mid = (l.x0 + l.x1) / 2
      const [a, b] = u.align === 'c' ? [mid - w / 2, mid + w / 2] : u.align === 'r' ? [l.x1 - w, l.x1] : [l.x0, l.x0 + w]
      return a < r0 || b > r1
    },
  },
  {
    id: 'S3',
    title: 'a heading kept on its one line at a smaller size; a small-capitals heading at the size TeX set it',
    verdict: ACCEPTED,
    date: DATE,
    words: '这里如果你按样式的话，主站和现在其实都行。关键取决于我们怎么做性能更好、实现更简洁长期更好维护，效果我们都可以接受。',
    example:
      "2608.16117v1-de p4 t12: on its original one line at 11.06 pt where today keeps the original's 11.96 on two lines; 2610.21312v1-zh p6 t70: a heading TeX sets in small capitals at 9.96 pt (its letters at 0.8 of it, 7.97, as the measure reads the original), v2's translation at 9.96, today's at 9.76",
    condition:
      "size, a heading: (a) v2 draws it on the original's line count on the page at a smaller size than today's, where today keeps a larger size on more lines than the original's; or (b) the part states it set in small capitals (its letters at `sc` of TeX's size, the size the measure reads the original at, within the size floor) and v2 draws its translation at TeX's size for it (within the floor), the size of a script that has no small capitals",
    holds(d, x) {
      if (d.flag !== 'size' || !d.unit) return false
      const u = x.unit(d)
      if (u?.kind !== 'heading' || !u.sides?.today || !u.sides.v2) return false
      const t = u.sides.today,
        v = u.sides.v2
      if (v.lines === v.olines && t.lines > t.olines && v.size < t.size) return true
      const st = x.member(u.part)?.style
      if (!st?.caps || !st.sc || !st.size || !v.osize) return false
      return Math.abs(v.osize / (st.size * st.sc) - 1) <= NEAR.size && Math.abs(v.size / st.size - 1) <= NEAR.size
    },
  },
  {
    id: 'S4',
    title: "a theorem shrunk a little more than today's",
    verdict: ACCEPTED,
    date: DATE,
    seen: "his verdict on the card whose example is 2610.40645 p22; the condition's two halves the coordinator's ruling of 2026-11-12: each a statement of one fit step against what the reader can compare the theorem with, the original beside it or production",
    words: null,
    example:
      "2610.40645v1-ja p22 t174: a theorem v2 sets at 10.64 pt where today sets 10.98, the original's 10.91 (one step under the original's); its p33 t283: v2 at 10.36 against today's 10.53 (0.62 of a step under today's)",
    condition:
      "size, a theorem v2 draws under the original's size, the unit whole (WHOLE), and either (a) at exactly one step of the fit's own grain under the original's size (SIZE_STEP, 2.5 % of the original's size: the step v2's sizes come in; set against the original beside it) or (b) at most one such step under today's size (set against production), each to the hundredth of a point the drawing reads sizes at. A theorem more than a step under today's and not exactly a step under the original's is judged as before. Today's size and the steps are reported beside: today may stand above the original (its misread of TeX's justification as size). The size read is the median of the unit's drawn lines on the page, each line at its own run's size (a unit a display splits is laid a run at a time, only a cramped run shrinking: the owner's ruling of 2026-10-09), never its first run's alone",
    holds(d, x) {
      if (d.flag !== 'size' || !d.unit) return false
      const u = x.unit(d)
      const v = u?.sides?.v2,
        t = u?.sides?.today
      if (u?.kind !== 'theorem' || !v?.osize || !t || !x.whole(u.key) || !(v.size < v.osize)) return false
      const step = SIZE_STEP * v.osize
      return Math.abs(v.size - (v.osize - step)) <= 0.01 + 1e-9 || t.size - v.size <= step + 0.01 + 1e-9
    },
    says(d, x) {
      const u = x.unit(d)
      const t = u.sides.today,
        v = u.sides.v2
      const step = SIZE_STEP * v.osize
      const half = Math.abs(v.size - (v.osize - step)) <= 0.01 + 1e-9 ? "one step under the original's" : "within a step of today's"
      const others = x.sizesOf(u.key).filter((o) => o.page !== x.n && Math.abs(o.size - v.size) > 0.01)
      return `${half}: today ${t.size} pt (${Math.round((t.size / v.osize) * 1000) / 1000} of the original's), v2 ${r2((t.size - v.size) / step)} of a step under it${others.length ? `; its lines on ${others.map((o) => `p${o.page} at ${o.size}`).join(', ')}: another run of it, laid at its own size` : ''}`
    },
  },
  {
    id: 'E1',
    title: 'a web or e-mail address cut over two lines at its own break point',
    verdict: ACCEPTED,
    date: DATE,
    words: '不想破坏通用性。我感觉现在这样也行，除非你认为这是一个非常大的问题，那我们再讨论要不要修',
    example: '2610.21880v1-zh p1 t3: a footnote\'s e-mail address cut after "uni-" (since round B12 drawn whole there: an address stays whole unless the line before it would be justified and visibly stretched)',
    condition:
      "elements, its pieces TeX set on one line drawn apart: the element they are cut from (the part's El whose ink holds their sources) is one the part states TeX sets as written (El.literal: a URL, an address, a code mark), and v2 draws its pieces in their order, each two either placed as on arXiv's page or cut at a line's end: the first ends its drawn row (no text of the unit after it there), the next opens the row under it (none before it), no row of the unit between",
    holds(d, x) {
      if (d.flag !== 'elements' || !d.unit) return false
      const m = /^element (\S+): its \d+ pieces TeX set on one line drawn apart/.exec(String(d.v2?.value ?? ''))
      if (!m) return false
      const key = d.unit.split(' ')[0]
      const ord = key.startsWith('p') ? Number(key.slice(1)) : x.unit(d)?.part
      const crops = (x.rec.v2?.crops ?? []).filter((c) => c[0] === ord && String(c[5]) === m[1] && c.length >= 11 && c[6] !== null).sort((a, b) => a[6] - b[6])
      if (crops.length < 2) return false
      // (the element the pieces are cut from: the part's El whose ink holds every piece's source on arXiv's page (a fresh row
      // numbers its pieces its own way, so the piece's number need not be the El's), one TeX sets as written)
      const holds = (b, c) => Math.min(b[2], c[8]) - Math.max(b[0], c[6]) > 0 && Math.min(b[3], c[9]) - Math.max(b[1], c[7]) > 0
      const el = (x.member(ord)?.els ?? []).find((e) => crops.every((c) => (e[2] ?? []).some((b) => holds(b, c))))
      if (!el?.[7]) return false
      const lines = (x.rec.v2?.units ?? []).filter((u) => u.id === ord).flatMap((u) => u.lines.filter((l) => !l.rot && l.n > 0))
      const rowOf = (c) => lines.filter((l) => l.y - 0.2 * l.size < (c[2] + c[4]) / 2 && (c[2] + c[4]) / 2 < l.y + 0.8 * l.size)
      let cuts = 0
      for (let i = 1; i < crops.length; i++) {
        const a = crops[i - 1],
          b = crops[i]
        const k = (a[3] - a[1]) / Math.max(1e-6, a[8] - a[6])
        const placed = Math.abs((b[1] + b[3]) / 2 - (a[1] + a[3]) / 2 - (k * ((b[6] + b[8]) / 2 - (a[6] + a[8]) / 2))) <= 1 && Math.abs((b[2] + b[4]) / 2 - (a[2] + a[4]) / 2 - (k * ((b[7] + b[9]) / 2 - (a[7] + a[9]) / 2))) <= 1
        if (placed) continue
        if (!(b[4] <= a[2] + 1)) return false
        if (rowOf(a).some((l) => l.x1 > a[3] + 1) || rowOf(b).some((l) => l.x0 < b[1] - 1)) return false
        if (lines.some((l) => l.y < (a[2] + a[4]) / 2 - 0.5 * l.size && l.y > b[4])) return false
        cuts++
      }
      return cuts > 0
    },
  },
  {
    id: 'A1',
    title: 'a last line of one character',
    verdict: ACCEPTED,
    date: DATE,
    words: '看起来效果我都能接受，用当前最简洁最干净最长期好维护的方式去做就行',
    example:
      '2610.30034v1-zh p7 t139, t140: two items of a theorem, each with its last line one character before its display, at the original\'s 9.96 pt on the original\'s two lines, where today shrinks them to 9.71 to keep one',
    condition:
      "align: v2 draws the unit at the original's size on the original's line count on the page, every line where TeX's alignment puts it (within the position floor) but its last, which holds one character and starts at the unit's own margin (its first original line's start, within the floor)",
    holds(d, x) {
      if (d.flag !== 'align' || !d.unit) return false
      const u = x.unit(d)
      const v = u?.sides?.v2
      if (!v || v.lines !== v.olines || !atOriginal(v)) return false
      const ol = (x.member(u.part)?.lines ?? []).filter((l) => l[0] === x.n)
      const lines = (x.rec.v2?.units ?? []).filter((w) => w.id === u.part).flatMap((w) => w.lines.filter((l) => !l.rot && l.n > 0 && l.x0 !== null)).sort((a, b) => b.y - a.y)
      if (!ol.length || lines.length < 2) return false
      const floor = posFloor(v.osize)
      const last = lines.at(-1)
      if (last.n !== 1 || Math.abs(last.x0 - ol[0][2]) > floor) return false
      const label = x.member(u.part)?.label?.ink
      const inkX = (l) => l.x0 + (OPENING.test([...l.text].find((c) => !/\s|￼/u.test(c)) ?? '') ? 0.5 * l.size : 0)
      const starts = (ol.length > 1 ? ol.slice(1) : ol).map((l) => l[2])
      return lines.slice(0, -1).every((l, j) =>
        j === 0
          ? Math.abs(inkX(l) - ol[0][2]) <= floor || (label && Math.abs(l.x0 - label[1]) <= floor)
          : starts.some((s) => Math.abs(inkX(l) - s) <= floor),
      )
    },
  },
  {
    id: 'O',
    title: 'a translated figure text touching the figure where today keeps it English',
    verdict: ACCEPTED,
    date: DATE,
    words: null,
    example:
      '2610.21312v1-zh p5, Figure 2(c)\'s legend "(isotropic)": v2 draws it translated at the original\'s place and size, over the top of the orange bar (173 device px); today keeps it English',
    condition:
      "over, a figure text (and the page's figure texts as a whole): v2 draws it translated where today draws no translation of it (no group of today's joined to it: the original's ink), at the original's place (its anchor and alignment within the position floor) and size (within the size floor): the translation in the right place, its ink over the figure's; the page's figure texts covered where, less those texts' pixels, v2's count is within the measure's floor of today's",
    holds(d, x) {
      if (d.flag !== 'over' || !d.unit) return false
      if (d.unit === 'figure texts') {
        const ov = x.rec.px?.fidelity?.over
        if (!ov) return false
        let rest = d.v2?.value ?? 0
        for (const [k, px] of Object.entries(ov.v2 ?? {})) if (px > 0 && k.startsWith('p:') && inPlaceKept(Number(k.slice(2)), x)) rest -= px
        return rest !== d.v2?.value && rest - (d.today?.value ?? 0) <= OVER_MIN
      }
      const key = d.unit.split(' ')[0]
      return key.startsWith('p') && inPlaceKept(Number(key.slice(1)), x)
    },
  },
  {
    id: 'A2',
    title: "a reference's next line set flush where the original indents it, as today's",
    verdict: ACCEPTED,
    date: DATE,
    words: null,
    example:
      "2610.10069v1-zh p27 t238 (every switch on): its second line starts 11.7 pt left of the original's indented one on both sides; today's is a row of crops alone, which the measure gave no reading",
    condition:
      "align: each line of v2's that stands off the original's line starts by more than the position floor has a line of today's on the same row that is a row of crops alone (no text: the alignment measure reads no start of it) whose first crop starts where v2's line's ink starts (within the floor): both sides set the line alike, the measure read today's not at all",
    holds(d, x) {
      if (d.flag !== 'align' || !d.unit) return false
      const u = x.unit(d)
      if (!u?.sides?.v2 || (u.align !== 'j' && u.align !== 'l')) return false
      const ol = (x.member(u.part)?.lines ?? []).filter((l) => l[0] === x.n)
      const lines = (x.rec.v2?.units ?? []).filter((w) => w.id === u.part).flatMap((w) => w.lines.filter((l) => !l.rot && l.n > 0 && l.x0 !== null)).sort((a, b) => b.y - a.y)
      if (!ol.length || !lines.length) return false
      const floor = posFloor(u.sides.v2.osize)
      const label = x.member(u.part)?.label?.ink
      const starts = (ol.length > 1 ? ol.slice(1) : ol).map((l) => l[2])
      const off = lines.filter((l, j) =>
        j === 0 ? Math.abs(l.x0 - ol[0][2]) > floor && !(label && Math.abs(l.x0 - label[1]) <= floor) : !starts.some((s) => Math.abs(l.x0 - s) <= floor),
      )
      if (!off.length) return false
      const tid = Number(u.key.slice(1))
      const tLines = (x.rec.today?.units ?? []).filter((w) => w.id === tid).flatMap((w) => w.lines)
      const tCrops = (x.rec.today?.crops ?? []).filter((c) => c[0] === tid)
      return off.every((l) => {
        const row = tLines.find((t) => Math.abs(t.y - l.y) <= 0.5 * l.size)
        if (!row || row.n > 0) return false
        const on = tCrops.filter((c) => c[2] < row.y + 0.8 * l.size && c[4] > row.y - 0.2 * l.size)
        return on.length > 0 && Math.abs(Math.min(...on.map((c) => c[1])) - l.x0) <= floor
      })
    },
  },
  {
    id: 'T2',
    title: "a table's header row with a cell kept as the original, the others translated",
    verdict: '①照现在',
    date: DATE,
    seen: "verification/readiness.zh.html, its question on a table's header row with a cell kept as the original (option 1: as v2 draws it now); his answer at 15:22, verification/owner-comments-readiness-2026-11-12.json item-4",
    words: '重构阶段现在的效果就已经满意了，可以放行。只是长期来说，如果你有更加智能、用户体验更好的做法可以实现的话，那欢迎你提建议给我',
    example:
      '1810.04805v2-zh p7, table 4\'s header: v2 translates "System" and "Dev" and keeps "Test" as the original, where today keeps the whole row the original\'s ("Dev" did not fit today); 2608.06701v1-zh p10, table 7\'s header: v2 keeps "#Instances" (the translator gave it back as it went) and translates the rest, where today translates the whole row',
    condition:
      "groups, a header group of TeX's grid (its group named `:h`): today draws the whole row one way (all translated or all the original's) and v2 draws it mixed, some cells translated and the others in their own words: the kept cell stays the original's, the others translated. A column or a body group is not this class, and a translated cell running past its own room is judged as before (`frame`)",
    holds(d) {
      if (d.flag !== 'groups' || !/^group \S+:h$/.test(d.unit ?? '')) return false
      return (d.today?.value === 'original' || d.today?.value === 'target') && d.v2?.value === 'mixed'
    },
  },
  {
    id: 'T1',
    title: "a line of an algorithm's pseudocode kept as the original where today translates it",
    verdict: 'pseudocode kept',
    date: '2026-11-08',
    seen: "the owner's ruling 5 of 2026-11-08 on the ten questions, relayed in English (so the record is quoted, not his words): the lab's STATE.md, 11-08, \"OWNER RULINGS on the 10 questions ... pseudocode kept\"; this README's ruling 5 (kept as the original by default); src/pdf-reader/engine/pipeline/instrument.mjs unitFactsOf (the body of an algorithm float kept as the original, as code is). The prepare states it since lane keep-reasons (e8a63d6af): the dump's `keptBy: 'pseudocode'`; the condition the coordinator's, 2026-11-12",
    words: null,
    example:
      "2608.25210v2-zh p8 t164 (v2's ord 152): a line of Algorithm 1's body, kept as the original by v2 (the dump: kept as the original, a line of an algorithm's pseudocode), translated by today",
    condition:
      "shown: today translates the unit and v2 draws it as the original (not laid, no group of it turned off, no line of v2's text drawn of it), its member one the prepare states kept as pseudocode: the dump of the run v2 is laid from (AXT_L1_DUMPS, `<paper>.prepare.json`, a unit's `keptBy: 'pseudocode'`), which v2.mjs reads into the v2 file's `pseudocode`. A unit drawn as the original that states no reason still counts; so does every unit where the run's dump predates the statement (lane keep-reasons, e8a63d6af): there the reason is not stated",
    holds(d, x) {
      if (d.flag !== 'shown' || !d.unit || d.today?.value !== 'translated') return false
      const ord = x.unit(d)?.part
      if (ord === null || ord === undefined || !(x.v2.pseudocode ?? []).includes(ord)) return false
      return drawnAsOriginal(ord, x)
    },
    says: () => "the prepare states it a line of an algorithm's pseudocode (the dump's keptBy), drawn as the original",
  },
  {
    id: 'T4',
    title: 'figure texts held whole as the original for a decorated word in their label, counted fewer than today',
    verdict: '同意你的建议',
    date: DATE,
    seen: "verification/readiness.zh.html, item-15 (W11, the three questions after the figure and table text research), part (a): until a ground can follow its word, hold the whole label or cell as the original (the recommendation he agreed to); his verdict, verification/owner-comments-readiness-2026-11-12.json item-15; the rule as built: lane decorated-whole, the prepare's `keptBy: 'decorated'` (`decorated: 'token' | 'label'` on the unit); the condition the coordinator's, 2026-11-12",
    words: null,
    example:
      "2608.06701v1-zh p1, the figure's box 1, box 10 and the plan's items 2 and 3, each holding a highlighted word: v2 holds 15 figure texts as the original (6 for their own word, 9 the other lines of their label), today translates them; figure texts drawn translated, today 45, v2 24",
    condition:
      "figures, the page's count: v2 draws fewer figure texts translated than today by no more than today's texts that stand in v2's figure members the prepare states held whole for a decorated word (the dump's `keptBy: 'decorated'`, v2.mjs `decorated`; each of today's drawn groups whose middle stands in such a member's lines, however today cut it), beyond what the measure's own set-asides explain (the texts kept by a mark, those no row serves); and every such member on the page drawn as the original: not laid, no group of it turned off, no line of v2's text drawn of it, so its ink stays where TeX set it at its size. A figure text v2 leaves the original's with no such statement still counts against the page",
    holds(d, x) {
      if (d.flag !== 'figures' || d.unit) return false
      const f = x.p.measures?.figures
      const ords = f?.decoratedOrds ?? []
      if (!ords.length || !(f.decorated > 0)) return false
      const t = d.today?.value,
        v = d.v2?.value
      if (![t, v].every(Number.isFinite)) return false
      const apart = (f.pitch ?? 0) + (f.identifier ?? 0) + (f.unmeasured ?? 0)
      if (t - v > apart + f.decorated) return false
      return ords.every((o) => drawnAsOriginal(o, x))
    },
    says(d, x) {
      const f = x.p.measures.figures
      return `today ${d.today.value}, v2 ${d.v2.value}: ${f.decorated} of today's texts stand in the ${f.decoratedOrds.length} held for a decorated word, drawn as the original${f.pitch || f.identifier ? `; ${(f.pitch ?? 0) + (f.identifier ?? 0)} kept by a mark` : ''}${f.unmeasured ? `; ${f.unmeasured} no row serves` : ''}`
    },
  },
  {
    id: 'T5',
    title: 'a cell or a figure label held whole as the original for a decorated word in it, where today translates it',
    verdict: '同意你的建议',
    date: DATE,
    seen: "verification/readiness.zh.html, item-15 (W11, the three questions after the figure and table text research), part (a): until a ground can follow its word, hold the whole label or cell as the original (the recommendation he agreed to); his verdict, verification/owner-comments-readiness-2026-11-12.json item-15; the rule as built: lane decorated-whole, PDF-READER §18.61, the prepare's `keptBy: 'decorated'`; T4 reads the same hold through the page's count of figure texts, T5 through the unit the dump states held; the condition the coordinator's, 2026-11-13 (lane pairs-91)",
    words: null,
    example:
      "2111.09276v1-zh p4, a table's body: twelve cells each holding a word on a highlighted ground, held whole as the original by v2 (the dump: kept as the original whole, a decorated word inside it), translated by today; two of its columns drawn mixed by them, where today translates them whole",
    condition:
      "shown: today translates the unit and v2 draws it as the original (not laid, no group of it turned off, no line of v2's text drawn of it), its member one the prepare states held whole for a decorated word (the dump of the run v2 is laid from, a unit's `keptBy: 'decorated'`, which v2.mjs reads into the v2 file's `decorated`); groups: a table's grid group today draws whole translated and v2 mixed, every cell of it v2 draws as the original (the difference's `asOriginal`, fidelity.mjs) one so held and so drawn, the others translated. A unit v2 leaves the original's with no such statement still counts, and so does a group today keeps whole",
    holds(d, x) {
      const held = (key) => {
        const ord = x.unit({ unit: key })?.part
        return ord !== null && ord !== undefined && (x.v2.decorated ?? []).includes(ord) && drawnAsOriginal(ord, x)
      }
      if (d.flag === 'shown') return !!d.unit && d.today?.value === 'translated' && held(d.unit.split(' ')[0])
      if (d.flag !== 'groups' || d.today?.value !== 'target' || d.v2?.value !== 'mixed') return false
      const kept = d.asOriginal?.v2 ?? []
      return kept.length > 0 && kept.every(held)
    },
    says: (d) => (d.flag === 'groups' ? `its cells ${d.asOriginal.v2.join(', ')} held whole for a decorated word (the dump's keptBy), drawn as the original` : 'the prepare states it held whole for a decorated word (the dump\'s keptBy), drawn as the original'),
  },
  {
    id: 'WB',
    title: 'no word is cut by a boundary between runs: a unit today reached its size or its line count by such a cut',
    verdict: "the coordinator's ruling",
    date: '2026-11-13',
    seen: "lanes/run-split.md (lab-data refactor-2026-11): the owner's report of 2026-11-12 on 2610.21106v1-zh p3 (\"Hes-\" | display | \"sian\" with Google's text), the law built in B.break (PDF-READER §18.7: the line before a run's boundary is a last line, TeX's own, tex.web §1145 and §816); the crops lanes/run-split/crop-remark-google-3.png and crop-16117-de-u28.png; the coordinator's ruling of 2026-11-13 accepting the step it costs",
    words: null,
    example:
      '2608.16117v1-de p9 and p10 t28: today fits the paragraph of nine displays at 0.875 of its size only by ending the line before display (33) in "Periodizitätsbezie-" and setting "hung:" after it; v2, the word whole, at 0.85 (10.16 pt against today\'s 10.46; 15 lines against 17 on p9). The same paper\'s t35 carries the fact too (p14, "erhal-") and reads nothing worse',
    condition:
      "size or line-count: TODAY's drawing of the unit ends a line before a boundary between runs inside a word, read from today's own dumps, exact, with no bound of its own (cutBeforeBoundary: the reader dump's line ending in the breaker's hyphen, today's copy writing no space after a hyphenated last word; the tap ledger's line on a block before a kept region, the next line's block after more of them; the two joined by page and baseline as the harness pairs a drawn line with a laid one), the unit whole. Today's size and line count of that unit were reached by a cut the law forbids (PDF-READER §18.7), so they are no reference for it. A unit today laid with no such cut is judged as before. The facts are today's dumps (baseline/reader, baseline/tap), which C1 freezes before the old engine goes, so the condition stays readable after the cut-over",
    holds(d, x) {
      if ((d.flag !== 'size' && d.flag !== 'line-count') || !d.unit) return false
      const u = x.unit(d)
      if (!u?.sides?.today || !u.sides.v2 || !x.whole(u.key)) return false
      return !!x.todayCut(u.key)
    },
    says(d, x) {
      const c = x.todayCut(x.unit(d).key)
      return `today ends its line before a boundary between runs on p${c.page} at ${c.baseline} in the breaker's hyphen ("…${c.text.slice(-24)}")`
    },
  },
  {
    id: 'AN',
    title: "a note of the author block follows the block's option (the owner, 2026-11-13)",
    verdict: "the owner's ruling",
    date: '2026-11-13',
    seen: "the owner's ruling of 2026-11-13 (STATE 01:03; design-display-2026-11-13.md 2b and its amendment in section 7): text the paper's code ties to the author block follows the names option both ways, a region of its own is body text; his look at staging the same day, 2611.03953v2-zh p1's correspondence footnote drawn in two translations across the switch; the rule as built: lane f2-author, PDF-READER §18.71",
    words: null,
    example:
      "1706.03762v7-zh p1: its three \\thanks of \\author{…} (\"Equal contribution…\", \"Work performed while at Google Brain.\", \"…Google Research.\") drawn as the original with the names off, where today translates them; 2611.03953v2-zh p1: ICML's footnote of its stored places",
    condition:
      "shown: v2 leaves the unit the original's because the reader's options leave it (its Page member `left`), and the part states the member a note its source ties to the author block: `of: 'author'` (a note written in an author command's argument, or one the paper's bindings attach to an author: Placed.of), or an ink unit of the names (`inknames`) the lay leaves so (the text a class sets of an author command's stored argument, ICML's footnote). With the names option on the note is translated and nothing is covered; any other unit v2 leaves the original's counts as before",
    holds(d, x) {
      if (d.flag !== 'shown' || !d.unit) return false
      const u = x.unit(d)
      if (u?.part === null || u?.part === undefined) return false
      const f = x.member(u.part)
      return x.laid(u.part)?.state === 'left' && (f?.of === 'author' || f?.kind === 'inknames')
    },
    says: (d, x) => `the part states it ${x.member(x.unit(d).part)?.of === 'author' ? "a note of the author block (Placed.of)" : 'an ink unit of the names'}; the names option off`,
  },
  {
    id: 'CT',
    title: "which of a table's cells is language is decided from the source and the table's structure (the owner, 2026-11-13)",
    verdict: "the owner's ruling",
    date: '2026-11-13',
    seen: "the owner's direction of 2026-11-13, 21:44 (decide whether a row, a column or a cell is to be translated, by its relations and group, not the translators' errors; production's model-names table reads more naturally), and his approval of the rule put to him (lane table-judge); the rule as built: R1 to R4, PDF-READER §18.72 (the engine's Unit.kept for a text that holds no ordinary word or only the paper's own names, the typesetter's block of a body column between two rules); it replaces his choice (C) of the same day, which CT stated before",
    words: null,
    example:
      '2611.03953v2-zh p7, Table 2: today keeps the column of MedQA, CaseHOLD, FinQA, IFBench and "Avg. Recovery" the original\'s (the names by today\'s name rule, the label by its column\'s decision); v2 keeps the four names (R1) and lays "Avg. Recovery", which its paper sets under a rule of its own (R4: its block is itself). And 2111.09276v1-zh p7: today lays the header "Howto-GEN" in its translation, v2 keeps it (R1: an identifier)',
    condition:
      "a table's cell the two readers decide otherwise by their table rules alone, either way: (a) today leaves it the original's by its name rule (today's reader dump: notLaid `kept`, mt.mjs nameCells) or by its group decision (`row: kept`, groups.mjs decideGroups), and v2 lays it (its Page member `laid`, a member of kind `cell`); or (b) today draws it (no reason in today's dump) and v2 leaves it the original's by this rule (its Page member `kept`, a `cell`, the prepare stating its unit kept as written, `keptBy` 'words' (R1), 'paperNames' (R2) or 'namesBlock' (R4: a text a names block of the paper's tables keeps), which v2.mjs reads into the v2 file's `words`, `paperNames` and `namesBlock`); or (c) today withholds it with its group for the group's two pages (today's reader dump: `group: on two pages`) and v2 lays it, as it lays a group on two pages like any other (the coordinator's ruling of 2026-11-13, lay/page.ts settleTies); every difference of that unit, and a grid group (`groups`) every cell of which the two sides draw otherwise is such a cell; and (d) `figures`, the page's count: v2 draws fewer figure texts translated than today by no more than today's texts that stand in v2's figure members the prepare keeps as written (`keptBy` 'words' or 'paperNames'; a figure text is in no names block), with those held for a decorated word (T4's) and those kept apart (one pitch, an identifier, no row), each such member drawn as the original. Not covered: a cell either side leaves the original's for another reason (a failure, a decorated word, one pitch, a pseudocode, a why), a figure text's other measures, and every other measure of a cell v2 lays (I3, I5 and the overflow measures stay hard)",
    holds(d, x) {
      const ordOf = (key) => x.unit({ unit: key })?.part
      const isCell = (ord) => ord !== null && ord !== undefined && x.member(ord)?.kind === 'cell'
      const todayKept = (key) => {
        const why = x.todayWhy(key)
        return why === 'kept' || why === 'row: kept' || why === 'group: on two pages'
      }
      const v2Laid = (key) => {
        const ord = ordOf(key)
        return isCell(ord) && x.laid(ord)?.state === 'laid'
      }
      const v2Kept = (key) => keptAsWrittenCell(ordOf(key), x)
      const either = (key) => /^t\d+$/.test(key ?? '') && ((todayKept(key) && v2Laid(key)) || (x.todayWhy(key) === null && v2Kept(key)))
      if (d.flag === 'groups') {
        const t = new Set(d.asOriginal?.today ?? []),
          v = new Set(d.asOriginal?.v2 ?? [])
        const moved = (d.cells ?? []).filter((k) => t.has(k) !== v.has(k))
        return moved.length > 0 && moved.every((k) => (t.has(k) ? todayKept(k) && v2Laid(k) : x.todayWhy(k) === null && v2Kept(k)))
      }
      // ((d) the page's count of figure texts: v2 fewer than today by no more than today's texts standing in v2's figure members
      // kept as written, those held for a decorated word (T4's) and those apart (one pitch, an identifier, no row), each such
      // member drawn as the original)
      if (d.flag === 'figures' && !d.unit) {
        const f = x.p.measures?.figures
        const ords = f?.asWrittenOrds ?? []
        if (!ords.length || !(f.asWritten > 0)) return false
        const t = d.today?.value,
          v = d.v2?.value
        if (![t, v].every(Number.isFinite)) return false
        const apart = (f.pitch ?? 0) + (f.identifier ?? 0) + (f.unmeasured ?? 0) + (f.decorated ?? 0)
        if (t - v > apart + f.asWritten) return false
        return [...ords, ...(f.decoratedOrds ?? [])].every((o) => drawnAsOriginal(o, x))
      }
      if (!d.unit) return false
      return either(d.unit.split(' ')[0])
    },
    says(d, x) {
      if (d.flag === 'figures') {
        const f = x.p.measures.figures
        return `today ${d.today.value}, v2 ${d.v2.value}: ${f.asWritten} of today's texts stand in the ${f.asWrittenOrds.length} figure members kept as written (R1, R2)${f.decorated ? `, ${f.decorated} in those held for a decorated word` : ''}, drawn as the original`
      }
      const t = new Set(d.asOriginal?.today ?? []),
        v = new Set(d.asOriginal?.v2 ?? [])
      const keys = d.flag === 'groups' ? (d.cells ?? []).filter((k) => t.has(k) !== v.has(k)) : [d.unit.split(' ')[0]]
      const one = (k) => {
        const why = x.todayWhy(k)
        if (why === 'kept') return "kept by today's name rule, laid by v2"
        if (why === 'row: kept') return "kept by today's group decision, laid by v2"
        if (why === 'group: on two pages') return "withheld by today with its group on two pages, laid by v2"
        const ord = x.unit({ unit: k })?.part
        if ((x.v2.words ?? []).includes(ord)) return 'laid by today, kept by v2 (R1: no ordinary word)'
        if ((x.v2.paperNames ?? []).includes(ord)) return "laid by today, kept by v2 (R2: the paper's own names)"
        return "laid by today, kept by v2 (R4: a names block of the paper's tables)"
      }
      const by = [...new Set(keys.map(one))]
      return `${d.flag === 'groups' ? `its cells ${keys.join(', ')}` : 'the cell'} ${by.join('; ')}`
    },
  },
  {
    id: 'CU',
    title: 'a cell that cannot be drawn stays the original by itself (PDF-READER §18.72); today kept the whole group for it',
    verdict: "the coordinator's ruling",
    date: '2026-11-13',
    seen: "the coordinator's ruling (c) of 2026-11-13 under the owner's choice of the same day (a table's cell is text like any other): a cell whose reply cannot be drawn in its cell stays the original by itself, as a body paragraph does, its group held only where the geometry needs it (a spanning cell; a group on two pages is laid like any other since the coordinator's ruling of the same day, CT's); his ruling the same day on 2602.23285v2-ja p19, covered by a ruling of its own; the rule as built: lane cells-like-body, lay/entry.ts holdsTable and lay/page.ts settleTies, PDF-READER §18.72",
    words: null,
    example:
      '2602.23285v2-ja p19, Table 7\'s column "Method / latent-ODE / latent-ODE": today withholds the column whole, the reply for latent-ODE not fitting its cell; v2 lays Method in its translation and leaves the two latent-ODE cells the original\'s',
    condition:
      "groups: a table's grid group today's settle withheld for a cell it could not draw (today's reader dump: each cell v2 lays `group: a cell unfit` or `group: a cell not drawn`, the group the original's whole in today's), drawn mixed by v2 because v2 leaves that cell (or those cells) the original's by itself: each cell v2 leaves the original's one today leaves so too, its v2 member stating a failure of its own (unfit, refused, unavailable, unwrapped, unproven, unlocated, a face, an error), not its group's (`cells`) nor no row (`none`), or kept as written by R1, R2 or R4 (PDF-READER §18.72: CT's (b), its dump's `keptBy`; 2602.23285v2-ja p19's latent-ODE an identifier); and v2 lays each of the group's other cells (its Page member `laid`, a `cell`, no line past TeX's text block bottom). Not covered: a group where v2 leaves the original's a cell today draws translated; a group today held for another reason (on two pages, CT's; a spanning cell, for which v2 holds the group too); a cell v2 lays past the bottom. Every other measure of those cells is judged as before (I3, I5 and the overflow measures stay hard)",
    holds(d, x) {
      if (d.flag !== 'groups') return false
      const today = new Set(d.asOriginal?.today ?? []),
        v2 = new Set(d.asOriginal?.v2 ?? [])
      const cells = d.cells ?? []
      // (a cell the prepare made no member of, no Page lays and v2's join does not reach: its state the candidate's own statement
      // of it (its dump's unit `unlaid`, the state its `why` names: "unlocated: not its source's words", 2610.40576v1 p17 t240),
      // the original's by itself)
      const memberOf = (key) => {
        const ord = cellOrd(key, x)
        if (ord !== null) return { kind: x.member(ord)?.kind, m: x.laid(ord) }
        const s = x.unlaid(key)
        return s ? { kind: s.kind, m: { state: String(s.why ?? '').split(':')[0] } } : null
      }
      const left = cells.filter((k) => v2.has(k)),
        laid = cells.filter((k) => !v2.has(k))
      if (!left.length || !laid.length || !cells.every((k) => today.has(k))) return false
      return (
        left.every((k) => {
          const u = memberOf(k)
          return (u?.kind === 'cell' && CELL_OWN.has(u.m?.state)) || keptAsWrittenCell(cellOrd(k, x), x)
        }) &&
        laid.every((k) => {
          const u = memberOf(k)
          return CELL_HELD.has(x.todayWhy(k)) && u?.kind === 'cell' && u.m?.state === 'laid' && !((u.m?.fit?.over ?? 0) > 0)
        })
      )
    },
    says(d, x) {
      const v2 = new Set(d.asOriginal?.v2 ?? [])
      const left = (d.cells ?? []).filter((k) => v2.has(k)),
        laid = (d.cells ?? []).filter((k) => !v2.has(k))
      const states = [...new Set(left.map((k) => x.laid(cellOrd(k, x))?.state ?? String(x.unlaid(k)?.why ?? '').split(':')[0]))]
      return `its cells ${left.join(', ')} the original's by themselves (${states.join(', ')}), ${laid.join(', ')} laid; today withheld the group for them`
    },
  },
  {
    id: 'CB',
    title: "a table cell laid in its room in its column (its box and the column's share of the blank beside it) at the largest size it holds (PDF-READER §18.13); today laid it in its own room, run on past its column where clipped at its floor",
    verdict: "the owner's decision",
    date: '2026-11-13',
    seen: "the owner's marks on staging (2611.03953v2-zh p13 Table 7, \"MOPD (TA init)\" smaller with room beside it; p16 Table 11, \"base\", \"teacher\", \"span\" under the original's size in a column wide enough) and his choice on the four ways the lane cell-room drew each table (arXiv, today, the column's box, the row's free paper): the column's box on every card and as a whole, the card where it draws a cell smaller than today included (1512.03385v1-zh p12); the coordinator's approval of this entry, its reading on ink, 2026-11-14; the owner's approval of 2026-11-14 (the column's own blank, his check list on RB3); the rule as built: lane cell-col, lay/adapt.ts columnRoomOf, PDF-READER §18.13",
    words: '方案一：按列的范围',
    example:
      '2611.03953v2-zh p13 t206: "MOPD (TA init)" at 0.9 of the size inside its Method column, where today sets it at 0.8 in its own width (frame: past its own room); 1512.03385v1-zh p12 t309: "val" at 0.9 inside its column, where today runs it on past the column at 1.0 (size)',
    condition:
      "size or frame, a table cell v2 lays (its Page member `laid`) in its room in its column: the part states Room.column for it (its column's box widened by the column's share of the blank beside it, never past its own side; docs/PDF-READER.md §18.13), its one line is no held line, and its Room.side stands at or past both edges of that room (the typesetter's columnRoomOf); v2's every drawn line of it inside that room BY ITS INK (the line's drawn characters, a CJK opening mark's blank first half and a closing mark's blank second half aside, as the measures read ink: verdict.mjs inkedLine), within the position floor; `frame` (a line past the cell's own room of before, the frame measure's): that alone; `size`: v2 larger than today, or smaller only where today's drawn line of it stands past that room by its ink, beyond the position floor (today ran it on past its column). Not covered: a cell whose ink v2 draws past that room; a cell v2 draws smaller than today where today's line stands inside that room (under the size its column allows); a cell whose column the part does not state; every other measure of the cell (its I3- and I5-like overlaps, over, shown, groups …) judged as before",
    holds(d, x) {
      if ((d.flag !== 'size' && d.flag !== 'frame') || !d.unit) return false
      const u = x.unit(d)
      if (u?.kind !== 'cell' || u.part === null || u.part === undefined) return false
      const f = x.member(u.part)
      const box = f?.column,
        l0 = f?.lines?.[0]
      if (f?.kind !== 'cell' || !box || f.lines.length !== 1 || !l0 || l0[9] & 1) return false
      if (f.side && (f.side[0] > box[0] + 0.01 || f.side[1] < box[1] - 0.01)) return false
      if (x.laid(u.part)?.state !== 'laid') return false
      const floor = posFloor(u.sides?.v2?.osize ?? f.style?.size)
      const linesOf = (side, id) =>
        (x.rec[side]?.units ?? []).filter((w) => w.id === id).flatMap((w) => w.lines.filter((l) => !l.rot && l.n > 0 && l.x0 !== null))
      const pastBy = (ls) => Math.max(...ls.map(inkedLine).map((l) => Math.max(box[0] - l.ix0, l.ix1 - box[1])))
      const v = linesOf('v2', u.part)
      if (!v.length || pastBy(v) > floor) return false
      if (d.flag === 'frame' || !(d.v2?.value < d.today?.value)) return true
      const t = linesOf('today', Number(u.key.slice(1)))
      return t.length > 0 && pastBy(t) > floor
    },
    says(d, x) {
      const f = x.member(x.unit(d).part)
      return `laid in its room in its column ${f.column[0]}-${f.column[1]}${d.flag === 'size' && d.v2.value < d.today.value ? ", where today's line runs past it" : ''}`
    },
  },
  {
    id: 'JK',
    title: "a Japanese or Korean paragraph at its script's pitch, fewer lines filling the height the original's take",
    verdict: "the owner's choice",
    date: '2026-11-16',
    seen: "whole pages laid at each class's pitch (staging/check-list-spacing2: jarticle, jsarticle, jlreq; xetexko, oblivoir), his choice exported 2026-11-15T17:10:35Z; the rule as built: PDF-READER §18.89 (rebuild/cm-d 737d765c2); the class the coordinator ruled the pitch's own effect (2026-11-16, the display gate's nine pages)",
    words: '改用 jlreq / 改用 xetexko / 改了之后，确实看起来挺均匀的。只要理论上不影响性能，我们就改吧',
    example:
      "2610.40645v1-ja p14 t93: 5 lines at the original's 10.91 pt and jlreq's pitch (1.369 x 13.55) against today's 7 and the original's 8, its last line 4.64 pt over the original's last; 2602.23285v2-ja p7 t74: 11 lines against 12 and 13, its last line under the original's",
    condition:
      "line-count: a member of a target whose script the ruling set a pitch for, Japanese or Korean (rules-for.ts scriptOf: Jpan, Kore), whose own base pitch (U.params leadOf over the rule set the tree holds, at the original's size and its pitch on the page, the upper median of its gaps as U.blocks reads it) stands above the original's; v2 sets it in fewer lines on the page than the original, at the original's size (within the size floor), laid above the original's pitch as the lay states it (its Page member's `fit.lead` over 1), and its lines fill its block at the pitch they are laid at: its last line on the page stands less than one laid pitch (the least gap between its laid lines there, else its leading times the original's pitch) over the original's last line on the page, or under it; the unit whole (WHOLE). A member laid at the original's pitch with fewer lines (a band left empty), one whose last line leaves a laid pitch or more over the original's last, one of more lines than the original, or another script, is judged as before",
    holds(d, x) {
      if (d.flag !== 'line-count' || !d.unit || d.pages) return false
      const target = String(x.v2?.pair ?? '').split('-').at(-1)
      if (!target || !PITCHED.has(scriptOf(target))) return false
      if (!(Number.isFinite(d.v2?.value) && Number.isFinite(d.original) && d.v2.value < d.original)) return false
      const u = x.unit(d)
      if (!u?.sides?.v2 || u.part === null || u.part === undefined || !x.whole(u.key) || !atOriginal(u.sides.v2)) return false
      return pitchFill(u, x, target) !== null
    },
    says(d, x) {
      const u = x.unit(d)
      const f = pitchFill(u, x, String(x.v2.pair).split('-').at(-1))
      return `laid at ${f.lead} x the original's pitch (the script's base ${f.base}), its last line ${r2(f.over)} pt from the original's last, under one laid pitch (${r2(f.pitch)})`
    },
  },
  {
    id: 'JK2',
    title: "a Japanese or Korean paragraph laid looser than the original's pitch and under its script's, a band of more than a line left under it",
    verdict: "the owner's choice",
    date: '2026-11-16',
    seen: "the two orders of the walk's knobs under the Japanese and Korean pitch laid as whole pages (rebuild/cm-d c61ea642c: the page loose and its tracking taken first; 5c525defb: its leading first), with the costs the page stated of the first (two paragraphs leaving more than a line of blank under them; nine a step smaller by the page's evening, §18.57); his choice of the first exported 2026-11-16T04:15:58Z (owner-comments-decide-jk-order.json, both scripts); the rule as built: PDF-READER §18.89",
    words: '用我选的那版（整页宽松，字距收紧）',
    example:
      "2609.20976v1-ja p5 t14: 10 lines at the original's 10.91 pt laid at 1.1 x its pitch (jlreq's base 1.369) where the original sets 15 and today 12, its last line 18.66 pt over the original's last, 1.25 laid pitches (14.9); p4 t13: 14 lines against the original's 20 and today's 15, 21.67 pt over, 1.6 laid pitches (13.55)",
    condition:
      "line-count: a member of a target whose script the ruling set a pitch for, Japanese or Korean (rules-for.ts scriptOf: Jpan, Kore), whose own base pitch (U.params leadOf over the rule set the tree holds, at the original's size and its pitch on the page, the upper median of its gaps as U.blocks reads it) stands above the original's; v2 sets it in fewer lines on the page than the original, at the original's size (within the size floor), laid above the original's pitch and under that base as the lay states it (its Page member's `fit.lead`: the page loose, the walk's leading short of the base), its last line on the page one laid pitch or more over the original's last and less than two (the least gap between its laid lines there, else its leading times the original's pitch): the blank of more than a line under it that the page he chose on stated, never two; the unit whole (WHOLE). Its tracking is not asked: the lay states t13's -0.03 and t14's +0.02. A member laid at the original's pitch or at its base, one whose last line leaves two laid pitches or more over the original's last, one of more lines than the original, or another script, is judged as before; one under a laid pitch over it is JK's",
    holds(d, x) {
      if (d.flag !== 'line-count' || !d.unit || d.pages) return false
      const target = String(x.v2?.pair ?? '').split('-').at(-1)
      if (!target || !PITCHED.has(scriptOf(target))) return false
      if (!(Number.isFinite(d.v2?.value) && Number.isFinite(d.original) && d.v2.value < d.original)) return false
      const u = x.unit(d)
      if (!u?.sides?.v2 || u.part === null || u.part === undefined || !x.whole(u.key) || !atOriginal(u.sides.v2)) return false
      const f = pitchFacts(u, x, target)
      return f !== null && f.lead < f.base && f.over >= f.pitch && f.over < 2 * f.pitch
    },
    says(d, x) {
      const f = pitchFacts(x.unit(d), x, String(x.v2.pair).split('-').at(-1))
      return `laid at ${f.lead} x the original's pitch, under the script's base ${f.base}, its last line ${r2(f.over)} pt over the original's last, ${r2(f.over / f.pitch)} laid pitches (${r2(f.pitch)})`
    },
  },
  {
    id: 'PO',
    title: "a paragraph its paragraphs opened where TeX opened them, a size step smaller by the page's evening, a line fewer than today's",
    verdict: "the owner's acceptance",
    date: '2026-11-16',
    seen: "2111.09276v1-zh p3 and p4, unit t60: the original, round 4a's lay and lane cm-c's (staging/check-list-paras/: its two paragraph points opened on TeX's lines on the door rows, 9.96 -> 9.71 pt by the page's evening, 10 -> 9 lines on p3), his answer of 2026-11-16; the rule as built: PDF-READER §18.69 (the compile move's C1) and §18.57",
    words: '接受（按原文分段，这一段略小）',
    example:
      "2111.09276v1-zh p3 t60: 9 lines at 9.71 pt, one step under the original's 9.96 by the page's evening, where today sets 10 at 9.96 and the original 13; its two paragraph points opened on TeX's lines, its last line on p3 the first paragraph's end as the original's",
    condition:
      "line-count: v2's Page member states the paragraph points its part states (`paras`: how many opened a block on the line TeX opened them on, how many flowed on for want of a sentence start, for want of its row's sentences) every one opened, one at least, and the unit evened by `size` (among `evened.by`) at exactly one fit step under the original's size (to the hundredth: SIZE_STEP, the engine's grain), the unit whole (WHOLE); v2 sets it in exactly one line fewer than today on the page, both at most the original's count. A unit that flows a point on, states none, is not one step smaller by the page's evening, or differs from today by more than a line, is judged as before",
    holds(d, x) {
      if (d.flag !== 'line-count' || !d.unit || d.pages) return false
      const t = d.today?.value,
        v = d.v2?.value,
        o = d.original
      if (![t, v, o].every(Number.isFinite) || t - v !== 1 || v >= o || t > o) return false
      const u = x.unit(d)
      if (!u?.sides?.v2 || u.part === null || u.part === undefined || !x.whole(u.key) || !oneStepOf(u.sides.v2)) return false
      const m = x.laid(u.part)
      const p = m?.paras
      return m?.state === 'laid' && Array.isArray(p) && p[0] >= 1 && p[1] === 0 && p[2] === 0 && !!m.evened?.by?.includes('size')
    },
    says(d, x) {
      const m = x.laid(x.unit(d).part)
      return `${m.paras[0]} paragraph point${m.paras[0] > 1 ? 's' : ''} opened on TeX's line, evened by ${m.evened.by.join(' + ')}`
    },
  },
  {
    id: 'FM',
    title: "a float's member at its own pitch, never spread: fewer lines than today's letter-spaced ones, the slack under it",
    verdict: '可以',
    date: '2026-11-17',
    seen: "staging/check-list-f28.zh.html (lab-data refactor-2026-11), the captions laid by the rule (cards 2, 3 and 5, his verdict on each the one this entry states; card 4, a caption a line shorter than its original at 1.30 from its first line, the white under it, named on the page as the class of 2610.30034v1-zh p11's caption and left with no verdict of its own) and his general words; his export of 2026-11-16T17:29:43Z, a copy in lanes/f28-notes/owner-comments-check-list-f28.json; the coordinator's ruling of 2026-11-17 (briefs/f28-notes.md): that caption KNOWN and accepted by his general words; the rule as built: PDF-READER §18.90 (rebuild/f28-lay)",
    words: '除了 reference 这里其他都可以\nreference 取决于哪种长期更正确 你来判断 。 如果新规则长期更好我们就用',
    example:
      "2610.30034v1-zh p11 t218 (Figure 1's caption): 2 lines at the original's 7.97 pt, laid at 1.3 x its pitch from its first line, where today letter-spaces it (its widest letter gap 0.08 em) onto 3 and the original sets 4; its last line 15.24 pt over the original's last",
    condition:
      "line-count: a float's member (the part states its kind `caption`: U.params floatMember, the typesetter's own class, PDF-READER §18.90) that v2 sets in fewer lines on the page than today, today's at most the original's count, at the original's size (within the size floor), the unit whole (WHOLE); laid as the rule lays it, never spread: its Page member's leading (`fit.lead`) no looser than its script's pitch over its own original pitch (U.params leadOf over the rule set the tree holds, at the original's size and its pitch on the page, the upper median of its gaps as U.blocks reads it: rule 1's), its first line on the original's first (the anchor measure within its floor), and its last line on the page no lower than the original's last (within the precision both are stated at, NEAR.room): the slack under it. Today's letter spacing is reported beside, never a condition. A caption laid looser than its script's pitch, off the original's first line, or ending under the original's last (room taken), one of as many lines as today or more, one smaller than the original, a body member or a note, is judged as before",
    holds(d, x) {
      if (d.flag !== 'line-count' || !d.unit || d.pages) return false
      const t = d.today?.value,
        v = d.v2?.value,
        o = d.original
      if (![t, v, o].every(Number.isFinite) || !(v < t) || t > o) return false
      const u = x.unit(d)
      if (!u?.sides?.v2 || u.part === null || u.part === undefined || !x.whole(u.key) || !atOriginal(u.sides.v2)) return false
      return ownPitch(u, x, String(x.v2?.pair ?? '').split('-').at(-1)) !== null
    },
    says(d, x) {
      const u = x.unit(d)
      const f = ownPitch(u, x, String(x.v2.pair).split('-').at(-1))
      return `laid at ${f.lead} x its pitch (its script's ${f.base}) from its first line, its last line ${r2(f.over)} pt over the original's last; the widest letter gap today ${u.sides.today?.letter ?? 'none'} em, v2 ${u.sides.v2.letter ?? 'none'} em`
    },
  },
]
/**
 * FM's facts of a float's member on the page (PDF-READER §18.90): its script's pitch over its own original pitch (leadOf, the rule
 * set the tree holds: rule 1's), the leading it is laid at (its Page member's), and how far its last line stands over the
 * original's last; null where the part's member is not a float's, it is not laid, it is laid looser than that pitch, its first
 * line stands off the original's first (the anchor measure past its floor), or its last line under the original's last
 */
function ownPitch(u, x, target) {
  const m = x.laid(u.part),
    f = x.member(u.part),
    v = u.sides.v2
  if (!target || !f || !floatMember(f.kind) || m?.state !== 'laid' || !m.lines?.length || !Number.isFinite(m.fit?.lead)) return null
  const ol = f.lines.filter((l) => l[0] === x.n).map((l) => l[4]).sort((a, b) => b - a)
  const p0 = upperMedianGap(ol)
  if (p0 === null) return null
  const base = leadOf([{ pitch0: p0 }], f.style?.size ?? v.osize, rulesFor(target).set)
  if (m.fit.lead > base + 1e-9 || !v.anchor || v.anchor.off > posFloor(v.osize)) return null
  const ys = m.lines.map((l) => l[0]).sort((a, b) => b - a)
  const over = ys.at(-1) - ol.at(-1)
  return over >= -NEAR.room ? { base, lead: m.fit.lead, over } : null
}
/** JK: the scripts whose pitch the owner's choice of 2026-11-16 set (PDF-READER §18.89): Japanese (jlreq), Korean (xetexko) */
const PITCHED = new Set(['Jpan', 'Kore'])
/** the upper median of the gaps between rows (baselines, top first), as U.blocks reads a block's pitch; none for one row */
function upperMedianGap(rows) {
  const g = rows
    .slice(1)
    .map((y, k) => rows[k] - y)
    .filter((v) => v > 0)
    .sort((a, b) => a - b)
  return g.length ? g[g.length >> 1] : null
}
/**
 * JK's and JK2's facts of a member on the page: the script's base over its original pitch (leadOf, the rule set the tree holds),
 * the leading it is laid at (its fit's), its laid pitch, and how far its last line stands over the original's last; null where
 * its base is not above the original's or it is laid at the original's pitch
 */
function pitchFacts(u, x, target) {
  const m = x.laid(u.part),
    f = x.member(u.part)
  const lead = m?.fit?.lead
  if (!f || !(lead > 1) || !m.lines?.length) return null
  const ol = f.lines.filter((l) => l[0] === x.n).map((l) => l[4]).sort((a, b) => b - a)
  const p0 = upperMedianGap(ol)
  if (p0 === null) return null
  const base = leadOf([{ pitch0: p0 }], f.style?.size ?? u.sides.v2.osize, rulesFor(target).set)
  if (!(base > 1)) return null
  const ys = m.lines.map((l) => l[0]).sort((a, b) => b - a)
  const pitch = pitchOf(ys) ?? lead * p0
  const over = ys.at(-1) - ol.at(-1)
  return { base, lead, pitch, over }
}
/** JK's: pitchFacts where its last line stands less than a laid pitch over the original's last (no band left empty), else null */
function pitchFill(u, x, target) {
  const f = pitchFacts(u, x, target)
  return f && f.over < f.pitch ? f : null
}
/** CU: today's reasons for a cell its settle withheld with its group for a cell it could not draw (today's reader dump), and the
 *  states of a v2 member left the original's by a failure of its own drawing or row, not its group's nor for no row */
const CELL_HELD = new Set(['group: a cell unfit', 'group: a cell not drawn'])
const CELL_OWN = new Set(['unfit', 'refused', 'unavailable', 'unwrapped', 'unproven', 'unlocated', 'face', 'error'])
/** CU: v2's ord of today's unit `key`: the page's unit of it, else v2's join (the v2 file's `today`, ord -> today's ord), a cell
 *  that neither side draws having no unit on the page */
function cellOrd(key, x) {
  if (!/^t\d+$/.test(key ?? '')) return null
  const u = x.unit({ unit: key })
  if (u?.part !== null && u?.part !== undefined) return u.part
  const t = Number(key.slice(1))
  const hit = Object.entries(x.v2?.today ?? {}).find(([, j]) => j?.today === t)
  return hit ? Number(hit[0]) : null
}
/** the measures that read a unit's content lost or changed against the original: a unit none of them finds v2 farther on (worse,
 *  or covered) on any of its pages is whole (the rulings L2 and S4) */
export const WHOLE = ['shown', 'elements', 'scripts', 'labels']
/** the classes he accepted that hold no page of the sheets the rulings were read against (round B13): no entry */
export const NO_PAGE_LEFT = [
  { id: 'W', title: 'figure text drawn lighter', date: DATE, words: '我看到你好像在小标题加粗的地方已经修了呀？没有看到什么肉眼可见的问题', why: "the gate's correction 10 (verification/gate-corrections.md): the `weight` measure reads each class's ink at another weight than the original's; both pages left worse before it (2608.25210 p2, 2609.20976 p11) are not worse" },
]

/** a figure member v2 draws translated, at the original's place and size, where today draws no translation of it (the O ruling) */
function inPlaceKept(ord, x) {
  if (!/figure/.test(x.member(ord)?.kind ?? '') || x.figurePairs.has(ord)) return false
  if (!(x.rec.v2?.units ?? []).some((u) => u.id === ord && u.lines.some((l) => l.n > 0))) return false
  const v = x.p.units?.find((u) => u.part === ord)?.sides?.v2
  if (!v?.anchor || !v.align || !atOriginal(v)) return false
  const floor = posFloor(v.osize)
  return v.anchor.off <= floor && v.align.off <= floor
}

/**
 * The paper's pass of the owner's rulings: each difference of `pages` worse by its measure (and not judged on the fresh rule's
 * re-lay: `relaid`, which the re-lay's own pass covered, verdict.mjs freshResolve) that a ruling's condition holds for is
 * covered (`worse` false, `covered` the ruling's id, its measure's `nearer` kept); each page counted again. `recOf(n)` the
 * drawing's record of page n as measured (the re-lay's merged in for its pages), `v2` the pair's v2 file, `laid` the v2 Pages
 * laid (n -> Page), `unsqueezed` the lay with no CJK line squeezed (n -> ord -> lines), `todayCut` and `todayWhy` today's dumps'
 *  facts by a unit's key (WB, CT)
 */
export function rulingsPass(pages, { recOf, v2, laid, unsqueezed, todayCut = null, todayWhy = null, unlaidOf = null }, recount) {
  // (each unit's line count over the paper's pages: today's drawn, v2's laid, and with no CJK line squeezed)
  const todayLines = new Map()
  for (const p of pages) for (const u of p.units ?? []) if (typeof u.sides?.today?.lines === 'number') todayLines.set(u.key, (todayLines.get(u.key) ?? 0) + u.sides.today.lines)
  const laidOf = (ord) => Object.values(laid ?? {}).reduce((n, pg) => n + (pg?.members ?? []).filter((m) => m.ord === ord).reduce((k, m) => k + (m.lines?.length ?? 0), 0), 0)
  const unsqueezedOf = (ord) => Object.values(unsqueezed ?? {}).reduce((n, pg) => n + (pg?.[ord] ?? 0), 0)
  // (the units a measure of content finds v2 farther on, before any ruling covers a difference: not whole)
  const notWhole = new Set()
  // (each unit's size on each page, and the units v2 sets a line of past TeX's room on any page: the block measure's)
  const sizes = new Map()
  for (const p of pages) for (const u of p.units ?? []) if (typeof u.sides?.v2?.size === 'number') (sizes.get(u.key) ?? sizes.set(u.key, []).get(u.key)).push({ page: p.page, size: u.sides.v2.size })
  const pastV2 = new Set(pages.flatMap((p) => p.pastRoom?.v2 ?? []))
  for (const p of pages) for (const d of p.diffs ?? []) if ((d.worse || d.covered) && WHOLE.includes(d.flag) && d.unit) notWhole.add(d.unit.split(' ')[0])
  for (const p of pages) {
    if (p.error) continue
    const rec = recOf(p.page)
    if (!rec) continue
    const facts = new Map((v2.facts?.[p.page]?.members ?? []).map((m) => [m.ord, m]))
    const x = {
      p,
      n: p.page,
      rec,
      v2,
      figurePairs: new Map(p.figurePairs ?? []),
      unit: (d) => p.units?.find((u) => u.key === d.unit.split(' ')[0]),
      whole: (key) => !notWhole.has(key),
      sizesOf: (key) => sizes.get(key) ?? [],
      laid: (ord) => (v2.pages?.[p.page]?.members ?? []).find((m) => m.ord === ord),
      pastV2,
      // (WB: where today's drawing of a unit (its key, today's ord) ends a line before a boundary between runs inside a word, read from
      // today's dumps by the caller, cutBeforeBoundary; none where the caller states nothing)
      todayCut: (key) => todayCut?.(key) ?? null,
      // (CT: why today's reader leaves a unit (its key, today's ord) the original's, its reader dump's notLaid or left `why`; none
      // where the caller states nothing)
      todayWhy: (key) => todayWhy?.(key) ?? null,
      // (a unit the candidate's prepare made no member of, by its key (today's ord): its dump's statement { kind, why }, join.mjs
      // candidateUnlaid; none where the caller states nothing)
      unlaid: (key) => unlaidOf?.(key) ?? null,
      member: (ord) => facts.get(ord) ?? Object.values(v2.facts ?? {}).flatMap((f) => f.members ?? []).find((m) => m.ord === ord),
      squeezeSaved: (u) => {
        if (!unsqueezed) return false
        const un = unsqueezedOf(u.part),
          own = laidOf(u.part),
          today = todayLines.get(u.key) ?? null
        return today !== null && un > own && un >= today
      },
    }
    let moved = false
    for (const d of p.diffs ?? []) {
      if (!d.worse || d.relaid || d.covered) continue
      const r = RULINGS.find((q) => q.holds?.(d, x))
      if (!r) continue
      d.worse = false
      d.covered = r.id
      // (what the page states beside the ruling, never its condition: L2's cause, S4's steps)
      const says = r.says?.(d, x)
      if (says) d.coveredSays = says
      moved = true
    }
    if (moved) recount(p)
  }
}

/** the rulings as the sheet and parity.json state them: each with the pages it covers and how many differences, and the classes
 *  accepted with no page left */
export function rulingsOf(pages) {
  return {
    date: DATE,
    seen: SEEN,
    general: GENERAL,
    rulings: RULINGS.map(({ holds: _h, says: _s, ...r }) => {
      const on = pages.filter((p) => p.diffs?.some((d) => d.covered === r.id))
      const said = (p) => [...new Set(p.diffs.filter((d) => d.covered === r.id && d.coveredSays).map((d) => d.coveredSays))]
      return {
        ...r,
        pages: on.map((p) => `${p.pair} p${p.page}${said(p).length ? ` (${said(p).join('; ')})` : ''}${p.worse ? ' (worse beside it)' : ''}`),
        differences: on.reduce((k, p) => k + p.diffs.filter((d) => d.covered === r.id).length, 0),
      }
    }),
    noPageLeft: NO_PAGE_LEFT,
  }
}
