// The registry (the page design B §1.1): every rule of today's typesetting with one named home, the inventory rows
// it is the one home of (the typesetter's inventory of its inputs: A1…G17, T1…T39, §3.x; "1F:<field>" a field of its §1F), the code it
// ports (engine 065c1d973, `src/pdf-reader/engine/`: L2 layer-proto/layer2.mjs, RUN layer-proto/run.mjs, TEX layer-proto/tex.mjs,
// other files by name), and its state. Data only. Rule ids and step names are a persisted vocabulary: the gate's ledgers and
// the tap (baseline/tap/) are kept in lab-data and read across versions, so an id is never renamed; a rule split in two
// keeps its parent's id in `parent`. The port's ledger, read by no product code: it lives in the lab (design-reduction R8),
// its ids typed by the package's own `RuleId`, which the lay's trace writes (packages/typeset/src/lay/trace.ts).
import type { Home, RuleId, Step } from '../../packages/typeset/src/types.ts'

/**
 * Where a rule stands in the port. `open`: not ported yet. `ported`: the same function, typed, inputs made explicit, its
 * replay equal to today's recorded output on every sampled case (`replay`: the tap's sample it is replayed from and the
 * cases). `void`: no counterpart in the typesetter, the inventory classes it as a guard of a re-derivation the stated fact
 * makes void, or its port went unwired with a stated fact in its place (`why`: which, and where the product reads it).
 * `changed`: ported with a difference, listed with its cause (`why`). `elsewhere`: a fact the prepare states (lane L1's
 * `packages/engine`), registered here so that every row of the inventory has one home
 */
export type RuleState =
  | { is: 'open' }
  | { is: 'ported'; replay: string; cases: number }
  | { is: 'void'; why: string }
  | { is: 'changed'; why: string; replay: string; cases: number }
  | { is: 'elsewhere'; lane: 'L1' }

export type RuleSpec = {
  id: RuleId
  home: Home
  /** the step of design-b's fixed order (§1.6) it is applied at */
  step: Step | 'prepare' | 'E1'
  /** the inventory rows and decisions it is the one home of */
  owns: readonly string[]
  /** today's code it carries */
  ports: readonly string[]
  /** 'ported': the same function, typed; 'moved': the same rule run by the prepare on A; 'replaced': a stated fact stands in */
  how: 'ported' | 'moved' | 'replaced'
  /** the owner's ruling it carries (inventory §4.3), by date */
  ruling?: string
  /** the Rules fields and constants it reads */
  reads: readonly string[]
  /** the file it lives in, under packages/typeset/src, once ported. A `.mjs` file is today's code moved as it is, its
   *  inputs made explicit (lab/typeset/move-fit.mjs lists every change), typed by the `.types.ts` beside it: its TypeScript
   *  port is still to come, held by the same replay */
  file?: string
  parent?: RuleId
  state: RuleState
}

const L1 = { is: 'elsewhere', lane: 'L1' } as const

const SPECS: readonly RuleSpec[] = [
  // ---------------------------------------------------------------- the unit's rules (step L1, L5, L6)
  {
    id: 'U.admit',
    home: 'unit',
    step: 'L1',
    owns: ['T1', 'T2', 'T4', 'T18', 'A9', 'B19', 'B26', '1F:refused'],
    ports: [
      'RUN:844 translated',
      'RUN:1173-1188 shapely, refusalOf',
      'RUN:1196-1218 decide',
      'RUN:827-831 judge',
      'TEX:35-46 kOfPieces',
      'TEX:66-80 locatedWhole',
      'RUN:834-843 placeByFile (pages, cut)',
      'RUN:737 unhiddenOf',
      'RUN:854 unanchoredOf',
      'RUN:3104 account',
    ],
    how: 'replaced',
    reads: ['N (the last page shown)'],
    state: {
      is: 'void',
      why: "the part states what U.admit derived: where a placement stays the original's whatever the rows (Placed.why: 'unlocated', the maker's reason, B19; 'unwrapped', the wrap cannot hide its ink, A9; 'page') and an element's placeholder the file cannot draw (El.unproven, T4), which the lay reads with the row's outcome and the reader's leave (lay/entry.ts contentOf and the members' states). Its port (unit/admit.ts, replayed on the tap's 27 sampled verdicts) was never wired into layPage and went as a dead module (2026-11-19)",
    },
  },
  {
    id: 'U.elements',
    home: 'unit',
    step: 'L5',
    owns: ['D2', '1F:prep'],
    ports: [
      'L2:1382-1465 resolvePlaceholders (the translation half)',
      'L2:1062 placeholdersOf',
      "TEX:404-435 cropsOf (the translation half: which resolution, in the row's order)",
      'L2:1018-1048 prepareUnit (the order of its parts)',
    ],
    how: 'ported',
    reads: [],
    file: 'unit/elements.ts',
    state: { is: 'ported', replay: 'every sampled reading with lanes/L3/replay/U.elements.json.gz', cases: 101 },
  },
  {
    id: 'U.leadMark',
    home: 'unit',
    step: 'L5',
    owns: ['T11'],
    ports: [
      'L2:1405 the first placeholder with nothing visible before it (the row half; leadMark L2:2029 is the page half, El.leads)',
    ],
    how: 'ported',
    reads: [],
    file: 'unit/elements.ts',
    parent: 'U.elements',
    state: { is: 'ported', replay: 'every sampled reading with lanes/L3/replay/U.elements.json.gz', cases: 101 },
  },
  {
    id: 'U.brackets',
    home: 'unit',
    step: 'L5',
    owns: ['T12'],
    ports: [
      'L2:1943-1956 bracketed',
      'L2:1413-1419, 1446-1457 its two uses (the inner rendering: unbracketed L2:1365 is the page half, El.brackets)',
    ],
    how: 'ported',
    reads: [],
    file: 'unit/elements.ts',
    parent: 'U.elements',
    state: { is: 'ported', replay: 'every sampled reading with lanes/L3/replay/U.elements.json.gz', cases: 101 },
  },
  {
    id: 'U.render',
    home: 'unit',
    step: 'L5',
    owns: ['D9'],
    ports: [
      'L2:1392-1440 each mode by its class and its stated rendering (drawnAs L2:1757 is the page half: El.text, El.ink, El.style)',
      'L2:1458-1464 a macro learnt by its rendering',
    ],
    how: 'ported',
    reads: [],
    file: 'unit/elements.ts',
    parent: 'U.elements',
    state: { is: 'ported', replay: 'every sampled reading with lanes/L3/replay/U.elements.json.gz', cases: 101 },
  },
  {
    id: 'U.rename',
    home: 'unit',
    step: 'L5',
    owns: ['T15', 'D12', 'A6'],
    ports: [
      'L2:1289-1306 renameRefs',
      'L2:1266 nameOfRow',
      'RUN:2026',
      'rules/tex-names.mjs:74-140 refName, conjunctionOf, refInTarget',
    ],
    how: 'ported',
    reads: ['words', "the packages' names (rules/tex-names.json, a data file of Rules)"],
    file: 'unit/rename.ts',
    state: {
      is: 'ported',
      replay:
        "samples/U.rename.json.gz (6) and the ledger's U.rename slot on every other sampled reading of its pairs (38)",
      cases: 44,
    },
  },
  {
    id: 'U.label',
    home: 'unit',
    step: 'L5',
    owns: ['T26', 'T27', 'E3', 'C10:drawn'],
    ports: [
      'L2:1184-1195 labelInTarget',
      'L2:1245-1259 headLabelInTarget',
      'L2:1230 spacedText',
      'RUN:740 relabels',
      'RUN:744-752 headOf',
      'RUN:2029-2042',
    ],
    how: 'ported',
    ruling: "2026-11-08 a figure's and a table's label in one form a paper, by its float's type",
    reads: [
      'words',
      'captions',
      "the target's head names (Rules.heads: data/rules/heads.ts, from rules/tex-names.json)",
      "the paper's own names (Part.paper.names, their rows: ownNamesOf)",
    ],
    file: 'unit/label.ts',
    state: {
      is: 'changed',
      why: "a caption whose part states its float's type (Label.float) is relabelled by the type, its number as printed (today's spelling of the name and the number read only where no type is stated): 'Table A1', 'Figure S3' relabelled beside 'Table 1', an algorithm's label kept",
      replay: "samples/U.label.json.gz (+ today's rules/tex-names.json); tests/unit/label-float.test.ts",
      cases: 15,
    },
  },
  {
    id: 'U.lead',
    home: 'unit',
    step: 'L5',
    owns: ['T29', 'E4', 'C25'],
    ports: ['RUN:2047-2072', 'RUN:1841-1847 unlead', 'L2:2912 styleOfChars'],
    how: 'ported',
    reads: ['words', "the paper's serif design (A3)"],
    file: 'unit/lead.ts',
    state: { is: 'ported', replay: "samples/U.lead.json.gz (+ the ledger's U.lead slot)", cases: 10 },
  },
  {
    id: 'U.marks',
    home: 'unit',
    step: 'L5',
    owns: ['T16', 'T17'],
    ports: ['L2:2666-2680', 'L2:2379 droppedHeld', 'L2:2363 markKind', 'L2:2773-2778', 'L2:2845-2878'],
    how: 'ported',
    reads: ['breaking.noStart'],
    file: 'unit/marks.ts',
    state: {
      is: 'ported',
      replay: "every sampled round of tokensOf2 (U.marks' and B.tokens' samples) against the ledger's U.marks slot",
      cases: 50,
    },
  },
  {
    id: 'U.breaks',
    home: 'unit',
    step: 'L5',
    owns: ['T19', 'T20', 'C14', 'C15', 'C16', 'C17', 'C18', 'C12:referenced'],
    ports: [
      'TEX:120-199 forcedBreaks',
      'TEX:222-255 paragraphBreaks',
      'TEX:515-531 measureOfLine, parts.breaks',
      "L2:1484-1525 finishUnit's maps (regionOf, breakAt, joinAt, paraAt, referenced, openBreaks; region, brk, room, brkAt)",
      'break-room.mjs pitchOf, roomOf, naturalOf',
    ],
    how: 'ported',
    reads: [
      'k.SHORT 0.5 em (a guard: TeX states the line a break ends, A.El.ends)',
      "Placed.lead (TeX's \\baselineskip, where the part states it)",
    ],
    file: 'unit/breaks.ts',
    state: {
      is: 'changed',
      why: "a forced break's frame pitch (its next line's, the grid's `joinAt`) is TeX's \\baselineskip where the part states it (Placed.lead with no 'lead' read), not the median of the frame's other gaps, which a gap TeX's \\lineskip rule opened under a tall line passes for one; the engine reads the break's room (El.ends) against the same pitch. A part that states none reads as today",
      replay: 'samples/U.breaks.json.gz (+ every sampled reading) and lanes/L3/replay/U.breaks.json.gz',
      cases: 101,
    },
  },
  {
    id: 'U.blocks',
    home: 'unit',
    step: 'L6',
    owns: ['T21', 'E10', 'E11', '1F:blocks'],
    ports: [
      'L2:2966-3032 blocks2',
      'L2:626-695 blocksOf2',
      'L2:549-576 measuresOf',
      'L2:3172-3176 evenGridOf',
      'L2:3037-3040 tightOf',
    ],
    how: 'ported',
    ruling: "2026-10-29 the even grid (lane B's B1)",
    reads: [
      "lineskip (TeX's log)",
      "Placed.lead (TeX's \\baselineskip, where the part states it)",
      'k.STEP_EM 2, k.MEASURE_TOL 0.5 (guards: TeX states the measure, Line m0..m1)',
    ],
    file: 'unit/blocks.ts',
    state: {
      is: 'changed',
      why: "a block's pitch is TeX's \\baselineskip where the part states it (Placed.lead with no 'lead' read: the marked compile's AXT-SKIPS as its paragraph ends), every block's of the unit, a single line's too, where none of its gaps is under it; today's read the upper median of its gaps, which a gap TeX's \\lineskip rule opened under a tall line passes for one (2602.23285v2-ja p4 t29: gaps 10.96 and 12.24, read 12.24): the even grid kept that gap where the translation set the tall line elsewhere, the push of its own tall line was added to it, and the paragraph's last line fell past TeX's text block bottom and it shrank. A part that states none reads as today. And a block that is not centred takes its left edge from the lines its text starts on, no kept line's: today's read it over all of them, and a table kept in place left of its paragraph set every line of the paragraph at the table's edge. The replay's samples are unchanged",
      replay: 'samples/U.blocks.json.gz',
      cases: 36,
    },
  },
  {
    id: 'U.decor',
    home: 'unit',
    step: 'L6',
    owns: ['T30', 'E9', 'E12', 'E13', 'E14', 'E15', 'E16', 'E17', 'E22'],
    ports: [
      'RUN:2101-2137',
      "RUN:2225-2238 the carried label's crop token",
      'L2:3048-3056 shortSkipsTo',
      'RUN:1576-1587 widen (its room: Room.side)',
      'RUN:1596-1607 keptAfter (Placed.join kept)',
      'L2:4316 originalLines',
    ],
    how: 'ported',
    reads: [],
    file: 'unit/decor.ts',
    state: {
      is: 'changed',
      why: "a label drawn anew that TeX hung beside its text (every text line of the member at one x past the label's end, the label at its first line's measure start: the caption package's `hang`) hangs its text at the drawn label's width, TeX's own \\hangindent rule (the coordinator's ruling of 2026-11-11): the label at its place, the space TeX set after it (lay/adapt.ts `hang`, `hangGap`), the first text there and every later line of the block from that edge to its right edge (B.slots' `hangGap` and `hung`, breakLines' `edge`); today's widened the first line's rectangle to the label (RUN:2039-2041), the block's edge the label's, and every line after the first ran under the label (2609.36054v2-zh p3, Figure 1; 46 captions in 4 papers of the 88). No sampled member hangs its label: the replay is unchanged",
      replay:
        "samples/U.decor.json.gz: its blocks by U.blocks' port, each widened line's room read from the captured page (the crop's baseline the reading's: within the line)",
      cases: 39,
    },
  },
  {
    id: 'U.params',
    home: 'unit',
    step: 'L6',
    owns: ['E6', 'E7', 'E23', 'E24', '1F:clear', '1F:s', '1F:P'],
    ports: [
      'RUN:2088-2089 s, base',
      'L2:796-803 unitSizeOf',
      'RUN:2244-2251 P',
      'L2:3073-3079 leadOf',
      'RUN:1822-1826 cjkAdvance',
      'RUN:1638-1672 edgesOf (its facts: Room.next, Line PINNED)',
      'RUN:1673-1675 clearanceOf',
      'L2:352-380 cellBands',
    ],
    how: 'ported',
    ruling: '2026-10-24 CJK_CAPS_SIZE 1',
    reads: ['fit.leadBase', 'cells.clear', 'cells.capMin', 'k.SOLID 1.25'],
    file: 'unit/params.ts',
    state: {
      is: 'ported',
      replay:
        "samples/U.params.json.gz (27: P, clear, fillable; its edges read from the captured page) and every sampled reading's s and base against the ledger's U.params slot (98)",
      cases: 125,
    },
  },
  // ---------------------------------------------------------------- the breaker (L7, inside the fit)
  {
    id: 'B.tokens',
    home: 'breaker',
    step: 'L7',
    owns: ['T39', 'E21', '1F:tokens'],
    ports: [
      'L2:2524-2890 tokensOf2',
      'L2:2406 glueOf',
      'L2:2472 caseRuns',
      'L2:2454 upperOf',
      'L2:2487 smallCapsAt',
      'no-start.mjs',
      'hyph.mjs',
    ],
    file: 'breaker/tokens.ts',
    how: 'ported',
    ruling:
      "2026-11-10 no space beside a full-width mark's blank side (xeCJK's rule; the owner's staging case 2611.03953v2-zh); 2026-11-12 a full-width mark's blank half is the measure of the face that draws it (lane cjk-punct, the owner's staging case 2611.03953v2 p13 in zh-TW and ja); 2026-11-12 no ordinary space before a full-width mark no line opens with, whatever stands before it (the coordinator's ruling on lane stray-stop, the owner's staging case 1706.03762v7-zh p4); 2026-11-13 two elements the source and the row set side by side are one word: glued, no slack between them, two crops TeX set on one line at TeX's distance between their starts (the coordinator's ruling on F8, the owner's staging case 2111.09276v1 p1)",
    reads: ['breaking.*', 'fit.autospace', 'fit.compressMax', 'words'],
    state: {
      is: 'changed',
      why: "a space after a full-width closing mark or before an opening mark (a mark of the CJK blocks, or a curly quote the target sets in its CJK face) is not set, whatever stands on the mark's other side: the mark carries its white, and a translator's space beside it doubled it (2611.03953v2-zh's references, every name followed by U+FF0C and a space: about 1 em of white where the original's comma and space held 0.3 em). Today's set it unless a CJK character stood on both sides. The replays read today's tokens through the ruling (tests/replay/tap.ts markSpaced): 1 of the 42 sampled rounds, 3 spaces; U.marks' 2 of 50, 4. And a mark's class (`punct`) is set only where the mark is full-width by that definition: a curly quote an alphabet's target sets in its Latin face, proportional, gets none, and no blank half of it hangs past a line's end (today's hung it half an em past the measure: 1810.04805v2-es p8 t155); tap.ts quotesUnmarked: 3 rounds, 10 quotes And a full-width mark's class (the token's `punct`: its blank half, which B.break hangs, cuts, compresses and squeezes) is the measure of the face that draws it (script.ts markOf: its glyph's ink within one half of its advance, read from the face files the website serves, data/marks.ts), none where its ink crosses the middle; today's classed the marks by a table of characters and none for Traditional Chinese (`centredPunct`), so Harano Aji Mincho's colon, drawn in the middle of its em, lost half of it under a crowded paragraph's compression, the digits after it on its ink (docs/PDF-READER.md §18.48). And an ordinary space (space, tab, line end; never a no-break, narrow or ideographic one) right before a full-width mark of the breaker's barred class (no line opens with it: UAX 14's no-start classes or the target's noStart) is not set, an element, a Latin word or a digit before it alike (tokens.ts markBarredStart; §18.18): Google sets one after an element before the text's own full stop or comma, drawn as a quarter em of white before the mark; today's set it. xeCJK and ctex keep that one case as an author's keystroke; here it is an engine's. No sampled round holds such a space: the replays' counts above are unmoved",
      replay:
        "samples/B.tokens.json.gz with lanes/L3/replay/B.tokens.json.gz, its faces B.faces' port's, today's tokens read through markSpaced; tests/unit/mark-space.test.ts",
      cases: 42,
    },
  },
  {
    id: 'B.faces',
    home: 'breaker',
    step: 'L7',
    owns: ['G2', 'A4'],
    ports: [
      'fonts.mjs:388 faceOf, :89-100 roleFaceOf, :83 CJK_SLANT_DEG',
      'rules/font-roles.mjs:340 rolesFor, :432 faceFor, :403 styled, :386 alphabetOf, :418 capsLetters, :423 ownSmallCaps',
      'rules/font-letters.mjs HOLDS, SMCP (data/faces.ts)',
    ],
    how: 'ported',
    ruling: "2026-10-06 faces are the role table's only",
    reads: ['faces'],
    file: 'breaker/faces.ts',
    state: {
      is: 'ported',
      replay:
        "every face faceOf gave the sampled rounds of tokensOf2 (lanes/L3/replay/B.tokens.json.gz faces); B.tokens' replay now sets its tokens in B.faces' port",
      cases: 50,
    },
  },
  {
    id: 'B.cover',
    home: 'breaker',
    step: 'L7',
    owns: ['T3', 'A8'],
    ports: ['RUN:2203-2207 FS.check(runsOfTokens(tokens))', 'fonts.mjs:314-325 runsOfTokens'],
    how: 'ported',
    reads: [],
    file: 'breaker/cover.ts',
    state: {
      is: 'ported',
      replay:
        "samples/B.tokens.json.gz: every sampled round's runs over its pair's table ({ ok: true }, its slot); `served` (3 units of the corpus) needs the served slices' coverage, which the tap does not record: synthetic",
      cases: 42,
    },
  },
  {
    id: 'B.measure',
    home: 'breaker',
    step: 'L7',
    owns: ['1F:tokens:w100'],
    ports: ['L2:2899-2907 measureTokens', 'L2:2303 w100', 'L2:2319 ink100', 'L2:2347 inkRight100'],
    file: 'breaker/measure.ts',
    how: 'ported',
    reads: [],
    state: { is: 'ported', replay: "samples/B.tokens.json.gz, the pair's metrics table", cases: 42 },
  },
  {
    id: 'B.slots',
    home: 'breaker',
    step: 'F2',
    owns: [],
    ports: [
      'L2:3206-3281 slotsAt',
      'L2:3137-3148 footFloorAt',
      'L2:3190 texRoomOf',
      'L2:597-610 flowMeasureAt',
      'L2:3061 inFlow',
    ],
    how: 'ported',
    ruling:
      "2026-11-08 the gap under a paragraph its own leading's alone; 2026-11-10 a borrowing paragraph's gap from the borrow's limit",
    reads: ['fit.borrow', 'tex.predisplay', 'k.SHORT_SKIP 0.3', 'Room.stays'],
    file: 'breaker/slots.ts',
    state: {
      is: 'changed',
      why: "a slot whose reach (SHORT_SKIP under its baseline to an em over it) meets ink that stays beside the unit's lines, no member's (Room.stays: amsthm's QED box after a proof's last words, 2610.40645v1-ja p12 t80 and p31 t260), keeps half an em off it, borrowed or not; today's slots ran across the block's hull and a ragged last line missed such ink by its shortness alone. And the owner's ruling of 2026-11-08 on the gap, chosen on a preview of two rules: footFloorAt holds the gap under a paragraph to its own leading alone, where today's held it to the larger of its own and the next paragraph's (the page fill's `next`), which pulled a paragraph whose translation nearly fills its block under the leading its own block allows (1810.04805v2 p8 t156 1.08 among 1.38-1.5, its own 1.14; 229 of 3,900 units of the 22 parity pairs, 228 looser by a median 0.02). The same floor under each paragraph TeX states inside a unit (paraFloorAt: a block whose next opens a paragraph in its column), at that paragraph's own leading (the owner's comment #9 on 2608.25210v2 p3: each paragraph of a unit filled at its own, S.fill.leads); today's held the unit's last alone. And a state that borrows TeX's room under a paragraph (floorOver, the owner's of 2026-11-10, option (i)) has the gap measured from the borrow's limit, its last line down to (L - 1) pitches over it, where today's held it from TeX's last line: a reference that needs every line of its own stood at the original's pitch among entries spread to 1.38 (1810.04805v2's references; their blocks' laid share 0.854 to 0.877); its fill leadings move (tests/replay/round.ts `L9 (i)`). The walk's states carry no `next` and no `box`: its replay is unchanged. And a block whose label TeX hung beside its text (`hang`, lay/adapt.ts) has its first slot start at the label with the space TeX set after it (`hangGap`, at the state's scale), and its later slots at the text's edge marked `hung`, which breakLines moves to the hang's edge it sets",
      replay:
        "the walk whole at F2 (layoutCut): F2's slot on every laid round of the sampled units (164, a borrowed line's 19 among them), as on the corpus (lab/typeset/replay-fit.mjs: 32,588 of 32,589 before the rulings of 2026-11-08)",
      cases: 164,
    },
  },
  {
    id: 'B.break',
    home: 'breaker',
    step: 'F2',
    owns: ['T22'],
    ports: [
      'L2:3365-3893 breakLines',
      'L2:3289-3355 cropExtent, lineExtent, tokW, squeeze',
      'hyph.mjs:68-142 hyphenationOf, breakPoints (breaker/hyph.ts)',
    ],
    how: 'ported',
    reads: ['fit.cjkJust', 'fit.spaceMax', 'fit.spaceMin', 'breaking.*', 'lineskip'],
    file: 'breaker/break.ts',
    state: {
      is: 'changed',
      why: "a CJK line's squeeze, and the stretch that tells whether it squeezes, count no gap inside a word (gapsOf: an item that continues its word, `brk` or `cont`): TeX sets no glue inside a word, and its url package breaks a URL at a penalty with no glue (\\Urlmuskip 0mu); today's counted every gap between a line's items (lane literal-fixes, 2608.25210v2 p17's URL). And on a line whose slot states a hung label's space (B.slots' `hangGap`), the first text after the label starts at the drawn label's end and that space (`tabbed`), the hang's edge every later `hung` slot of the block takes (`edge`): TeX's hang is the label's box. And a squeeze takes the blank half of every mark its face measures one in (the tokens' `punct`), where today's took it of a list of characters (SQUEEZE_MARKS) that left out the colon, the semicolon and the marks of exclamation and question whatever the face (docs/PDF-READER.md §18.48). And the line before a run's boundary (a kept region the next slot lies after) is a last line on the walk's run past too, as TeX's partial paragraph before a display (line_break with \\parfillskip): no hyphenation at its end, set ragged; today's run past ended it as any full line, a Latin word hyphenated across the display (2610.21106v1-zh p3, docs/PDF-READER.md §18.7; the replay restates today's line so, tests/replay/tap.ts lastBeforeRegion: over the corpus 32,396 of 32,589 rounds as today, the five more the rule's, four lines' mode and 2608.16117v1-de unit 28's state, 0.875 to 0.85)",
      replay:
        "the walk whole at F2 (layoutCut): F2's slot on every laid round of the sampled units (164; the lines' ends of 7 rounds whose tokens hold a word's break point read to a millionth of a point, tests/replay/tap.ts wordGlued) and of the corpus (lab/typeset/replay-fit.mjs: 32,588 of 32,589 before the rule)",
      cases: 164,
    },
  },
  {
    id: 'B.place',
    home: 'breaker',
    step: 'F2',
    owns: ['G1'],
    ports: ['L2:3980-4037 placeItems', 'L2:4139-4160 laidOut'],
    how: 'ported',
    reads: [],
    file: 'breaker/place.ts',
    state: {
      is: 'changed',
      why: "a line not set as Latin text spreads its slack, and its squeeze, over the gaps between its items but those inside a word (break.ts gapsOf: an item that continues its word, `brk` or `cont`, or an element set right after the one before it with nothing between in the source or the row, `tight`, tokens.ts sideBySide): TeX sets no glue inside a word, and its url package none at a URL's break points; today's spread it over every gap, so a URL whose line ends are joins (lane url-join), cut at its break points, was letter-spaced to the measure (lane literal-fixes, 2608.25210v2 p17: 1.9-2.7 pt after each `/`). Nor before a hung label's text and inside the label (tabOf: TeX's hang is a box), so the text's first line starts on the edge its other lines stand on",
      replay:
        "the walk whole at F2 (layoutCut): F2's slot on every laid round of the sampled units (164; the lines' ends of 7 rounds whose tokens hold a word's break point read to a millionth of a point, tests/replay/tap.ts wordGlued: the rule moves a line's slack between its gaps, never its end) and of the corpus (lab/typeset/replay-fit.mjs: 32,588 of 32,589 before the rule); tests/unit/placement.test.ts",
      cases: 164,
    },
  },
  {
    id: 'B.cuts',
    home: 'breaker',
    step: 'F2',
    owns: ['T23'],
    ports: ['L2:3894-3942 pageCutsOf', 'L2:3965 withPageBreaks'],
    how: 'ported',
    ruling: "2026-10-30 frames fill as TeX does; 2026-11-10 the frames' share within the page's band",
    reads: [],
    file: 'breaker/cuts.ts',
    state: {
      is: 'changed',
      why: "a cut also stands where the fit sets the line its frame's share begins with in that frame or later, marked `share`: today's set none there, the frame before not full at the fit's state. A marked cut is read by a lay at a state that holds the share alone (breakLines, keepsPages), the page fill's where every frame before the last holds it at or above its page's band floor (S.fill.leads frameShareOf, S.fill.page; the owner's of 2026-11-10): 2610.22065v1-zh p5 t94, 8 lines and 2, TeX's, where the fit left 7 and 3. Every other lay, the fit's own among them, reads the tokens as today's",
      replay:
        "the walk whole at F2 (layoutCut): F2's slot on every laid round of the sampled units (164) and of the corpus (lab/typeset/replay-fit.mjs: 32,588 of 32,589, the one a crop's box the tap does not record) (3 cut), its cut tokens counted without the share's (18 rounds hold one)",
      cases: 32588,
    },
  },
  // ---------------------------------------------------------------- the fit
  {
    id: 'X.walk',
    home: 'fit',
    step: 'F2',
    owns: ['T31', '1F:layout'],
    ports: ['L2:4041-4080 statesOf', 'L2:4085 sharedStates', 'L2:4102-4137 layoutUnit2'],
    how: 'ported',
    reads: [
      'fit.order',
      'fit.leadBase',
      'fit.leadFloor',
      'fit.trackMin',
      'fit.compressMax',
      'fit.borrow',
      'fit.floor',
      'fit.step',
      'fit.pastFoot',
      'k.PAST_FOOT 1.5',
    ],
    file: 'fit/walk.ts',
    ruling:
      "2026-11-08 borrowing bounded by TeX's facts, before shrinking: a room under a whole line offered too; 2026-11-12 a last line up to 1.5 pt under TeX's text block bottom before each step down the sizes, on by default, the reader's switch turning it off",
    state: {
      is: 'changed',
      why: "the borrow knob offers the whole of TeX's room wherever a block has any, where today's offered it only where a block's room held a whole line at its pitch: a line TeX's \\lineskip rule sets lower takes a fraction of a line, which the room holds (2602.23285v2-ja p5 t32: 1.25 pt of 10.82, a pitch 10.96, shrunk to 9.71 where today kept 9.96), and a state after it (a looser leading) lays into it too. The replays read today's room as today's walk offered it (tests/replay/tap.ts ruledRoom, roomUnderIn). And before each step down the sizes (the shrink knob), at the size it would leave, a state whose last line may stand PAST_FOOT under TeX's text block bottom, the next ink's bound as it is, keeping only the depth its lines took (the owner's ruling of 2026-11-12, docs/PDF-READER.md §18.37): today borrowed past the bottom by its pixel map's room, a share of a pitch, as deep as it ran (2602.23285v2-ja t29 2.50 pt, 2608.16117v1-de p23 12.1 pt over the folio); the port by TeX's bottom and a bound in points",
      replay:
        "the walk whole at F2 (layoutCut): F2's slot on every laid round of the sampled units (164, a borrowed line's 19 among them), as on the corpus (lab/typeset/replay-fit.mjs: 32,588 of 32,589, the one a crop's box the tap does not record), today's room as its walk offered it",
      cases: 164,
    },
  },
  {
    id: 'X.cut',
    home: 'fit',
    step: 'F2',
    owns: ['3.6'],
    ports: ['L2:3952-3962 layoutCut'],
    how: 'ported',
    reads: [],
    file: 'fit/cut.ts',
    state: {
      is: 'ported',
      replay:
        "the walk whole at F2 (layoutCut): F2's slot on every laid round of the sampled units (164) and of the corpus (lab/typeset/replay-fit.mjs: 32,588 of 32,589, the one a crop's box the tap does not record) (3 cut)",
      cases: 32588,
    },
  },
  {
    id: 'X.at',
    home: 'fit',
    step: 'L10',
    owns: [],
    ports: ['L2:4263 layoutAt'],
    how: 'ported',
    reads: [],
    file: 'fit/at.ts',
    state: {
      is: 'ported',
      replay:
        'inside layoutCut where a unit is cut at its frames, and in every search of S.fill.leads (31,612 corpus rounds reaching their out)',
      cases: 31612,
    },
  },
  {
    id: 'X.numbered',
    home: 'fit',
    step: 'F4',
    owns: ['E17:numbered'],
    ports: ['RUN:2272-2286'],
    how: 'ported',
    reads: [],
    file: 'fit/numbered.ts',
    state: {
      is: 'ported',
      replay:
        'chained from F2 on every laid round of the sampled units and of the corpus (tests/replay/round.ts, lab/typeset/replay-fit.mjs): its slot (64 ran on the corpus)',
      cases: 64,
    },
  },
  {
    id: 'X.lastLines',
    home: 'fit',
    step: 'F2',
    owns: ['T25'],
    ports: ['L2:4291-4314 toLastLines', 'RUN:2136 lastLines'],
    how: 'ported',
    ruling: "2026-10-19 a heading on the original's last baseline",
    reads: [],
    file: 'fit/last-lines.ts',
    state: {
      is: 'ported',
      replay:
        "the walk whole at F2 (layoutCut): F2's slot on every laid round of the sampled units (164) and of the corpus (lab/typeset/replay-fit.mjs: 32,588 of 32,589, the one a crop's box the tap does not record) (11 sampled with lastLines)",
      cases: 32588,
    },
  },
  {
    id: 'X.runs',
    home: 'fit',
    step: 'F6',
    owns: ['T6', 'T32', 'E28', '1F:runs', '1F:whole'],
    ports: [
      'L2:4171 runsOf',
      'L2:4211 runParams',
      'L2:4223 layoutRuns',
      'L2:4252 joinRuns',
      'L2:4390-4400 keepsPages',
      'RUN:2298-2309',
    ],
    how: 'ported',
    ruling: '2026-10-09 sizes per unit',
    reads: [],
    file: 'fit/runs.ts',
    state: {
      is: 'changed',
      why: "a unit split by its displays whose fit as one sets it at none of its states, so that the further steps set it as one below the floor (X.further), is laid a run at a time too: a run that fits at no state takes the further steps alone, never smaller than the unit as one (layoutRuns' `further`, lay/member.ts F6), so that one cramped run is no other run's matter (the owner's report of 2026-12-16, docs/PDF-READER.md §18.7). Today's laid such a unit as one below the floor, its roomy runs with it. No unit of the tap's is one (none of its 2,060 units split by their displays is set by the further steps): the replays are today's, held by tests/unit/cramped-run.test.ts",
      replay:
        'chained from F2 on every laid round of the sampled units and of the corpus (tests/replay/round.ts, lab/typeset/replay-fit.mjs): its slot (25,617 ran; 25,459 at 2026-12-16, the base and the change alike)',
      cases: 25617,
    },
  },
  {
    id: 'X.further',
    home: 'fit',
    step: 'F6',
    owns: ['T5', 'E27'],
    ports: ['RUN:1796-1814 fitFurther', 'RUN:1738-1753 widenOverPaper', 'RUN:1699-1729 paperTo (its room: Room.side)'],
    how: 'ported',
    ruling: "2026-11-13 a table cell's room is its column's box; 2026-11-14 and its share of the blank beside it",
    reads: ['fit.further', 'fit.floorMin'],
    file: 'fit/further.ts',
    state: {
      is: 'changed',
      why: "a single-line table cell whose room in its column the part states (Room.column: its column's box widened by the column's share of the blank beside it, never past its own side) is laid in that room at every size, its 'widen' step none (lay/adapt.ts columnRoomOf: `wide` null), so that its 'shrink' sets it below the floor in the same room: the largest size not over the original's that fits its room in its column (the owner's decisions of 2026-11-13 and 2026-11-14, docs/PDF-READER.md §18.13). Today's widened a cell clipped at its floor in its own ink's width half way to the glyph beside it, so that a cell missing its room by much was drawn larger than one missing it by little, and past its column. A cell whose room the part does not state is widened as today: the replay's samples state none, and are unchanged",
      replay:
        'chained from F2 on every laid round of the sampled units and of the corpus (tests/replay/round.ts, lab/typeset/replay-fit.mjs): its slot (584 ran; the widened blocks, Room.side, from the slot)',
      cases: 584,
    },
  },
  // ---------------------------------------------------------------- what flows share
  {
    id: 'S.table.read',
    home: 'shared',
    step: 'L2',
    owns: ['T7', 'A11', 'B28', '3.4:read'],
    ports: ['RUN:1235-1246 readGroup', 'RUN:2969-2985 the split', 'rows.mjs:265-292 layerRows'],
    how: 'replaced',
    ruling: '2026-10-24 a table with one English cell beats an English table',
    reads: [],
    state: {
      is: 'void',
      why: "no group is read from its members' rows: which cells are language is the engine's Unit.kept, a cell that cannot be set is the original's by itself, its group held only where it spans (lay/entry.ts holdsTable, the coordinator's ruling (c) of 2026-11-13), and a group laid is settled by S.table.settle (lay/page.ts settleTies). Its port (shared/table-read.ts, readGroup replayed on 2,059 calls of the corpus) was never wired into layPage and went as a dead module (2026-11-19)",
    },
  },
  {
    id: 'S.table.groups',
    home: 'shared',
    step: 'L2',
    owns: ['3.4:decide'],
    ports: ['groups.mjs:37-43 groupOf', 'rows.mjs:265-292 layerRows'],
    how: 'ported',
    ruling:
      "2026-11-08 a table's cells drawn by group, the way the production site draws them; 2026-11-13 (c) a cell that cannot be drawn is the original's by itself, its group held only where the geometry needs it; 2026-11-13 the owner's direction (21:44, approved): what of a table is language is decided from the source's facts and the table's structure, the engine's Unit.kept (R1, R2, R4), no table rule in the typesetter",
    reads: [],
    file: 'shared/table-groups.ts',
    state: {
      is: 'changed',
      why: "the groups over TeX's grid places (Placed.cell), for the hold and the settle, and no decision of what a cell is: today's decideGroups kept a whole column where NAMES_SHARE (0.4) of its cells came back from the translator as they went or were kept; here which cells are language is the engine's Unit.kept (R1, R2 and the paper's names blocks, R4: PDF-READER §18.72), laid as any kept unit is; and a cell not set before its lay holds its group only where it spans (lay/entry.ts holdsTable), where today's held it for any reason but the wrap's (the coordinator's ruling (c) of 2026-11-13)",
      replay:
        'tests/unit/table-groups.test.ts over hand-made parts (the corpus rows the parity reads are decided already)',
      cases: 19,
    },
  },
  {
    id: 'S.names',
    home: 'shared',
    step: 'L3',
    owns: ['T9', 'T28', 'G15', 'A25'],
    ports: [
      'RUN:1355-1425 paintNames',
      'L2:1205-1227 nameInTarget, nameStyleOf',
      'L2:4755-4812 nameRuns, nameScriptRuns',
    ],
    how: 'ported',
    ruling: 'babel names wherever TeX identified them (D1a I4)',
    reads: ['words', 'fit.floorMin'],
    file: 'shared/names.ts',
    state: {
      is: 'ported',
      replay:
        "every babel name of the corpus against the baseline's reader dumps (lab/typeset/tests/replay/names.ts, lab/typeset/replay-names.mjs): 503 of 503 (206 drawn on their own, line x0/baseline/text; 297 leading a unit, its word against U.lead's slot); the names' rows, the page's draw and the rule set's labels from today's bundle and code (lab/typeset/tests/replay/today-names.ts)",
      cases: 503,
    },
  },
  {
    id: 'S.figures',
    home: 'shared',
    step: 'L4',
    owns: ['T10', 'G16', 'A26'],
    ports: [
      'RUN:1441-1496 paintFigures',
      'figure-fit.mjs:42-69 fitFigure (fitFigureSet over one item)',
      'figure-fit.mjs:1-76 lineOf, sameAsSource',
      'L2:4824-4836 figureRuns',
    ],
    how: 'ported',
    reads: ['fit.floorMin'],
    file: 'shared/figures.ts',
    state: {
      is: 'changed',
      why: "a translation fitted and anchored by its ink, as every line the breaker sets: the blank half of a full-width mark at its line's edge (B.break leadOf and hangOf at its target's first state: an opening mark's leading half, a closing mark's trailing half) is no part of the line it needs and stands past its anchor's edge, where today's set it by its advance (the parity's ink reading, 9744efab3: 32 figure texts of its pages a quarter em off their original's middle or half an em short of its end, 1810.04805v2 p16's masked-LM label 3.49 pt at 6.97). A mark's blank half is its run's face's measure (script.ts markOf, §18.48), no longer the target's `centredPunct`; the replay's today's marks are runs whose faces state no measure. And each figure text is fitted by its own width alone (the owner's ruling of 2026-11-13 on a figure's sets, (B): each at its own size), where today's fitted a set (one column or one baseline of a figure) by one factor, the least any member's width needed: a label no wider than its original keeps the original's size beside a mate its width steps, and a text drawn that was not moves none of its mates",
      replay:
        "every figure text of the 123 reader dumps (tests/replay/figures.ts, lab/typeset/replay-figures.mjs --marks=today): with today's marks (no mark's em holding a blank half, as a target whose faces centre them) drawn, why and line (x0, baseline, rot, text) all today's but the rulings' departures, named: 7 today left crowded over a stroke drawn (`cleared`, F41) and 388 drawn larger than their today's set's least that start elsewhere for it (`untied`: a centred or right-aligned one, a turned one along its run); by ink 571 more move, 415 level ones' x0, 153 turned ones' place along their run, 3 left unfit by their advance drawn (364 untied, 7 cleared); the figure rows, views, sets and units read off today's bundle; kept, untranslated, unhidden, served, waiting: synthetic",
      cases: 14351,
    },
  },
  {
    id: 'S.rowStart',
    home: 'shared',
    step: 'F1',
    owns: ['E18', 'T34', '1F:ledBy'],
    ports: [
      'RUN:2152-2183',
      "RUN:2215-2224 the row label's crop token",
      'RUN:1623-1628 ownLabelOnRow (its fact: Placed.join, the label)',
    ],
    how: 'ported',
    ruling:
      "2026-11-09 a translated author line reflows as one line, set with the alignment TeX gave it (the coordinator's, on the owner's 2604.14228v3)",
    reads: [],
    file: 'shared/row-start.ts',
    state: {
      is: 'changed',
      why: "a line of TeX's that several members share whole and TeX set centred or flush right (RowLine: their own marks' alignment, a member made on A taking the line's) is laid as one run, its members run on and the run placed as TeX placed the line (lay/flow.ts layLine), where today's left a centred member where TeX set it (RUN:2152 `!b.centred`) and each translation, shorter, left a hole before the next: 2610.21106v1 p1's amsart \"A AND B\", 36.11 pt where TeX set 3.32; and a paragraph of several such lines (RowLine's rows: IJCAI's eleven names over three lines, each \\and's comma the next name's label, 2611.00342v1 p1) laid as one run over its lines, each line then placed as TeX placed it, where each name stood centred on its own original's middle, a hole before each comma; and one TeX set flush left (§18.60), laid from its start, where each member's room ended at the next one's label, which moves with it (2609.20976v1 p1, JCAP's names at 0.9 though the line had room after its last)",
      replay:
        "every F1 slot of the corpus (ledgers/*.ledger.json.gz): keptBetween, a page fact, taken from the slot's verdict where it decides; the lines it lays as one run, synthetic (tests/unit/entry.test.ts) and the 23 such lines of the 88 papers' parts (lanes/author-line)",
      cases: 1349,
    },
  },
  {
    id: 'S.nameLed',
    home: 'shared',
    step: 'F1',
    owns: ['E19'],
    ports: ['RUN:2184-2192'],
    how: 'replaced',
    reads: [],
    state: {
      is: 'void',
      why: "the part states the pair as its flow (the name a member, the unit after it joined on the name's row, Placed.join), and the lay starts the unit's first line where the member before it ends, TeX's separation after it, as on any shared row (lay/adapt.ts rowStart, S.rowStart's); a name the part binds to the member after it is that member's lead (Placed.bound, lay/lead.ts). Its port (shared/name-led.ts, replayed on the corpus's 9 F1 slots) was never wired into layPage and went as a dead module (2026-11-19)",
    },
  },
  {
    id: 'S.onLeadRetry',
    home: 'shared',
    step: 'F3',
    owns: ['E25'],
    ports: ['RUN:2256-2269'],
    how: 'ported',
    reads: [],
    file: 'shared/on-lead.ts',
    state: {
      is: 'ported',
      replay: 'chained after F2 on every laid round of the corpus (lab/typeset/replay-fit.mjs): its F3 slot',
      cases: 3,
    },
  },
  {
    id: 'S.overFollower',
    home: 'shared',
    step: 'F5',
    owns: ['E26', '1F:over'],
    ports: ['RUN:1754-1789 overFollower', 'RUN:2287-2292'],
    how: 'ported',
    ruling: "2026-11-03 the run-in head over its row; 2026-11-10 the row before the head's size",
    reads: [],
    file: 'shared/over-follower.ts',
    state: {
      is: 'changed',
      why: "a head its row holds only by shrinking runs on over its row too, taken where it is set larger there: today's took the row for a clipped head alone, and since the size tie (2026-11-08: one paragraph's text at one scale) a head shrunk in its row sets its paragraph at its scale (the owner's report of 2026-11-10, 2611.03178v1-zh p16: \"ML Coding.\" and its paragraph at 0.85 of the body among paragraphs at full size). Over the 90 pairs with stored rows, 29 heads (34 with every toggle on) to 1 or nearer it, no paragraph smaller",
      replay:
        "chained from F2 on every laid round of the corpus (tests/replay/round.ts, lab/typeset/replay-fit.mjs): its slot (1,291: 25 taken, their layouts whole), before the shrunk case; the sampled rounds hold no head its row holds only by shrinking; the follower's first line read off today's bundle (tests/replay/today.ts)",
      cases: 1291,
    },
  },
  {
    id: 'S.relay',
    home: 'shared',
    step: 'F9',
    owns: ['3.1:relay', '1F:noOver'],
    ports: ['RUN:2540-2559 settleLeadOf', 'RUN:2565-2602 relay'],
    how: 'ported',
    reads: [],
    file: 'shared/relay.ts',
    state: {
      is: 'ported',
      replay: 'never taken on the corpus (the tap: no relay round, F9 0): synthetic tests (tests/unit/cover.test.ts)',
      cases: 0,
    },
  },
  {
    id: 'S.share',
    home: 'shared',
    step: 'F8',
    owns: ['E29', '1F:share'],
    ports: ['L2:4363-4378 shareOf', 'L2:4331-4347 inkEndOf', 'L2:4322 onShare', 'RUN:2312-2316'],
    how: 'ported',
    reads: [],
    file: 'shared/share.ts',
    state: {
      is: 'ported',
      replay:
        "chained from F2 on every laid round of the sampled units and of the corpus (tests/replay/round.ts, lab/typeset/replay-fit.mjs): its slot (1,266 ran; the row the follower's F1, the kept row, or the share's own)",
      cases: 1266,
    },
  },
  {
    id: 'S.settle',
    home: 'shared',
    step: 'F7',
    owns: ['T35'],
    ports: ['RUN:305-307 settleLayout', 'L2:387-392 clearLines'],
    how: 'ported',
    reads: [],
    file: 'shared/settle.ts',
    state: {
      is: 'ported',
      replay:
        "chained from F2 on every laid round of the corpus (tests/replay/round.ts, lab/typeset/replay-fit.mjs): its slot (5,678: 435 moved), the cells' bands over the page's rules read off today's bundle (tests/replay/today.ts)",
      cases: 5678,
    },
  },
  {
    id: 'S.fill.leads',
    home: 'shared',
    step: 'L9',
    owns: ['E30', '1F:fillLead', '1F:fillTop', '1F:fitLines'],
    // (closerLead and guessCloser, which the page fill read too until the gap ruling of 2026-11-08, are the fill leadings' alone)
    ports: [
      'RUN:512-558 fillLeadsOf',
      'RUN:2617-2624 unitFillLeads',
      'RUN:569-579 closerLead',
      'RUN:587-595 guessCloser',
    ],
    how: 'ported',
    reads: ['fill.lead', 'fill.leadRel', 'fit.leadFloor'],
    file: 'shared/fill-leads.ts',
    state: {
      is: 'changed',
      why: "the owner on staging, 2026-11-08 (each paragraph fills the original's block, as its neighbours): a unit over a page or column break has each frame's own fill leading beside its own (frameLeadsOf), where today's held every frame to the one its fullest frame allowed (1810.04805v2 p6: four lines at the original's pitch in a frame of five); and each paragraph TeX states inside a unit (a block that opens one: SpanAt.opens, El.opens) a frame of its own, its leading its own (the owner's comment #9 on 2608.25210v2 p3: a prompt box's text held to the original's pitch by its unit's run-in line, which needed both its lines, beside a box whose run-in line took one and whose text spread; the ruling of 2026-11-08, (a)); the frames filled where the gap under the unit takes its fill leading closer than its fit's too (1810.04805v2 p6/p7 t119: five lines on p6 at the original's pitch and one of two characters alone on p7, its fit's four and two). And the frames' share (frameShareOf, the owner's of 2026-11-10): each frame filled while it holds TeX's share of the unit's lines, lowered towards the original's pitch only where it must, with the leading each frame before the last holds it at, which the page fill keeps where every one is at or above its page's band floor; recorded where it lays something the frames' own leadings do not. The unit's fill leading, top and line count, its L9 slot, as today's, but a round that borrows room (B.slots' option (i), tests/replay/round.ts `L9 (i)`)",
      replay:
        "chained from F2 on every laid round of the sampled units and of the corpus (tests/replay/round.ts, lab/typeset/replay-fit.mjs): its slot (31,612 rounds that reach their out); the frames' own leadings in the page replays where they differ",
      cases: 31612,
    },
  },
  {
    id: 'S.fill.target',
    home: 'shared',
    step: 'L10',
    owns: ['3.3:target'],
    ports: ['RUN:329-345 pageTarget', 'RUN:235-236 BODY_KINDS'],
    how: 'ported',
    reads: ['fill.band', 'fill.kinds'],
    file: 'shared/fill-target.ts',
    state: { is: 'ported', replay: 'every call of the corpus: ledgers/*.ledger.json.gz passes[].target', cases: 3014 },
  },
  {
    id: 'S.fill.page',
    home: 'shared',
    step: 'L10',
    owns: ['T33', '1F:fillable'],
    ports: ['RUN:325-327 fillUnitsOf', 'RUN:365-490 fillPage', 'L2:4407-4424 keepsShare', 'RUN:2365-2394 fillPass'],
    how: 'ported',
    ruling:
      "2026-10-09 one page size; 2026-11-08 no letter spacing on a table cell; 2026-11-08 the gap under a paragraph its own leading's alone; 2026-11-10 the frames' share within the page's band; 2026-11-12 a paragraph under the page's band takes the fit's tracking, TeX's room and one size step where that brings it into the band, and at a column's foot the room past TeX's text block bottom it needs, a line at most",
    reads: ['fill.band', 'fill.track', 'fill.size', 'fit.step', 'fit.trackMin'],
    file: 'shared/fill-page.ts',
    state: {
      is: 'changed',
      why: "the page's one size found a step up at a time, the first a body unit no longer holds ending it, where today's halved the steps (the owner's word of 2026-11-08: today's effect, by the simplest search and the fewest lays); a page that grows not at all is tried once, not twice. Every page's size today's halving gives (the 22 parity pairs' 344 pages laid both ways, 2026-11-08: growth's lays 223 to 153 of about 89,400); and a table cell takes no tracking from the page's fill (TeX stretches no tabular entry; the owner's ruling of 2026-11-08), where today's tracked a CJK cell short of its fill: such a cell is laid untracked, its decision otherwise today's (pass.ts trackedCells); and the next paragraph's leading is no longer read (the owner's gap ruling of 2026-11-08, B.slots): no unit is set closer for it, so a decision tells neither `next` nor `closer`, and a pass where today's held a gap to the next paragraph's leading lays otherwise (tap.ts flooredIn) And the gap over a unit whose paragraph over it cannot end higher (headOf: its last line alone on the one line TeX set in its last frame, a column's or a page's first, TeX's widow): its own leading is the whole paragraph's, its frame before's, and the unit under it starts lower within its own lines by what that gap lacks (the owner on staging, 2610.20967v1-zh p4: a one-line continuation 10.41 over a paragraph set at 13.43, under one set at 14.78; ruling (a) of 2026-11-08); where its own lines leave no room, as before. And a unit over frames keeps TeX's share of its lines in each (S.fill.leads frameShareOf, its cuts marked `share` read) where every frame before the last holds it at or above the page's band floor, the target less the band, else its frames as without it (the owner's of 2026-11-10: unbounded, the share set 34 of the 50 frames it tightened over the corpus at 1.0, a pair at a column's foot where the fit had left one line); a paragraph that borrows room still votes in the page's target (2610.20484v1-zh p8, 1.45 where it was 1.30). And a body unit a frame of two lines or more of which stands under the page's band floor is laid again at its fitted state with the fit's own knobs in the fit's order, its tracking to the fit's bound, the room TeX left under it, one size step (0.975 of the original's, never lower), kept at the first that brings every such frame into the band, no frame gaining a line (evenOf, docs/PDF-READER.md §18.57; the owner's guidance of 2026-11-12, the coordinator's ruling under it): today's left it under the band (1810.04805v2 p3 t30, 6 lines at 1.17 among 1.47, now 5 at 9.75 pt and 1.41); its vote is its own, so the page's target is today's. Where none does, a frame ending a column may take the room past TeX's text block bottom (the borrow's FitState.over), a line of its pitch at most, the next ink at TeX's separation, only as deep as the band's floor needs (the owner's ruling of 2026-11-12: 2602.23285v2 p15 t131, two lines at 1.0 among 1.46, now at 1.41, 4.5 pt past the bottom)",
      replay:
        "every pass of the corpus before the change (tests/replay/pass.ts, lab/typeset/replay-fill.mjs: 3,013 of 3,014), and of the three pairs tests/replay/fill-page.test.ts replays but a pass the gap ruling or a frame's own leading changes; the 344 pages of the parity pairs laid both ways; and every pass of the corpus (tests/replay/pass.ts, lab/typeset/replay-fill.mjs): each unit laid by the chain from F2, the pass's target, each unit's decision, the page's size, each unit filled and each begun unit's L10 slot (3,013 of 3,014; the other holds the one unit whose walk differs at F2), a cell today tracked untracked",
      cases: 3013,
    },
  },
  {
    id: 'S.table.settle',
    home: 'shared',
    step: 'L11',
    owns: ['T8', '1F:withheld', '3.4:settle'],
    ports: ['RUN:2401-2409 withhold', 'RUN:2411-2425 settleGroup'],
    how: 'ported',
    ruling:
      "2026-11-13 (c) a cell that cannot be drawn is the original's by itself, its group held only where the geometry needs it; 2026-11-13 a group on two pages is laid like any other, each cell by itself",
    reads: [],
    file: 'shared/table-settle.ts',
    state: {
      is: 'changed',
      why: "the verdict today's but its pages (tableSettle: a cell unfit, or painted), what it withholds not: a cell its lay could not draw whole is the original's by itself, the group's other cells laid, as a paragraph's would be; the group withheld whole only where that cell spans (lay/page.ts settleTies; the coordinator's ruling (c), under the owner's a table's cell is text like any other). Today's withheld the group whole for any cell unfit: with cells judged like body text, one unfit reply took back the whole of its header or column (the display gate at 2026-11-13: 26 groups, 144 cells on 19 pages). Today's withheld a group whose cells lie on two pages whole, its first page painted before its last was laid; each page's part holds every member of a tie it touches, so every page lays the group whole, and the group is laid like any other (the coordinator's ruling of 2026-11-13, PDF-READER §18.72: the tap's 15 such groups, every one painted)",
      replay:
        'the verdict on every call of the corpus (ledgers/*.ledger.json.gz settles, tests/replay/table-settle.test.ts: as today but its 15 groups on two pages, counted apart); what it withholds, tests/unit/page-wait.test.ts and table-groups.test.ts',
      cases: 1479,
    },
  },
  // ---------------------------------------------------------------- what the reader paints, hides, selects and links
  {
    id: 'D.groups',
    home: 'emit',
    step: 'E1',
    owns: ['T13', 'T14', 'T24', 'G3', 'A10'],
    ports: ['hide.mjs:46-99 unitHiding (its groups; planes B and C have no counterpart)'],
    how: 'ported',
    ruling: '2026-10-30 frames fill as TeX does; a block lights whole',
    reads: [],
    file: 'emit/groups.ts',
    state: {
      is: 'ported',
      replay:
        "hand-made members held to today's unitHiding (lab/typeset/tests/unit/groups.test.ts): off bits, shown ink; a group in Placed.fixed never off",
      cases: 9,
    },
  },
  {
    id: 'D.display',
    home: 'emit',
    step: 'E1',
    owns: ['G9:items', '3.5'],
    ports: ['L2:4633-4694 lineRuns', 'L2:4695 runEdge', 'L2:1875 cropPartsOf'],
    how: 'ported',
    reads: ['tex.copySpace'],
    file: 'emit/display.ts',
    state: {
      is: 'ported',
      replay:
        "every laid unit of the 123 reader dumps (tests/replay/display.ts, lab/typeset/replay-display.mjs): from the chain's and the fill's final layout, size, leading, each line's page, x0, x1, baseline and text, each crop's piece and box (32,023 of 32,035; the other 12 are the one F2 difference and its page's pass)",
      cases: 32023,
    },
  },
  {
    id: 'D.text',
    home: 'emit',
    step: 'E1',
    owns: ['T37', 'G14', 'A28'],
    ports: [
      'textlayer.mjs:108 segsOfUnit',
      'textlayer.mjs:151 nameSeg',
      'textlayer.mjs:241 textLayerOf (by marked content)',
    ],
    how: 'replaced',
    reads: ['tex.copySpace'],
    state: {
      is: 'void',
      why: "the laid page's text layer is the reader's (packages/reader/src/compose/text.ts, carried from today's textlayer.mjs and text-layer.mjs at baf2083e0): A's text content, the items under a group that is off dropped and the member's laid items put in their place, the group told by the marked content the wrap names each group's ink with (design-a §1.4); the typesetter emits none. Its port (emit/text.ts, segsOfUnit replayed on 308,051 segments) was never wired into layPage and went as a dead module (2026-11-19)",
    },
  },
  {
    id: 'D.links',
    home: 'emit',
    step: 'E1',
    owns: ['T36', 'G13', 'G12', 'A27'],
    ports: ['links.mjs:344-369 matchUnit (owners stated)', 'links.mjs:485 placeUnit', 'RUN:1044-1128 linkUnit'],
    how: 'ported',
    reads: [],
    file: 'emit/links.ts',
    state: {
      is: 'changed',
      why: "a mark TeX set as written whose copy holds no white space (a URL, a DOI: the engine joins its lines, lane url-join, 2026-11-10) and whose annotations name one target is one link over its whole drawing (Target.word): TeX's line break split it into an annotation a line, and the translation draws the word whole, where the second line's part stood past DRIFT_BOUND in its run and was dropped (2610.40645v1-ja p38, p39; 2608.06701v1-zh p12). Today's split the word at the space its text held, and placed each part on its own run",
      replay:
        "placeUnit against today's on every laid unit of the corpus (lab/typeset/replay-emit.mjs): 70,174 records over 14,359 units; matchUnit's tiers and pairs on hand-made cases (the baseline records no links); tests/unit/entry-lit-links.test.ts",
      cases: 70174,
    },
  },
  {
    id: 'D.sentences',
    home: 'emit',
    step: 'E1',
    owns: ['T38', 'G11', 'G8'],
    ports: ['words.mjs:212-267 addUnitWords', 'words.mjs:159-169 tokenBand', 'L2:4718 keptLines'],
    how: 'ported',
    reads: [],
    file: 'emit/sentences.ts',
    state: {
      is: 'ported',
      replay:
        "addUnitWords against today's on every laid unit's every page of the corpus (lab/typeset/replay-emit.mjs): 1,914,671 tokens; keptLines and the kept ink on hand-made cases",
      cases: 1914671,
    },
  },
  // ---------------------------------------------------------------- facts the prepare states (lane L1, packages/engine)
  {
    id: 'F.chains',
    home: 'fact',
    step: 'prepare',
    owns: ['3.1:chains', 'B22', '1F:lead', '1F:follows'],
    ports: ['need.mjs:37-57 rowLeadOf', 'need.mjs:112-164 lineAfterOf'],
    how: 'moved',
    reads: ['k.SHARED_SEP 3 em'],
    state: L1,
  },
  {
    id: 'F.align.cell',
    home: 'fact',
    step: 'prepare',
    owns: ['E8', 'B3'],
    ports: ['RUN:1508-1535 cellCentred'],
    how: 'moved',
    reads: [],
    state: L1,
  },
  {
    id: 'F.room',
    home: 'fact',
    step: 'prepare',
    owns: ['E20', 'A19', 'A20', 'A23', '3.2'],
    // (today's freeFor, RUN:1677-1687, the room a block borrowed under it: its rule ported, its room TeX's (the owner's ruling of
    // 2026-11-08): the engine states the depth under each run's last baseline of the next ink's baseline and of TeX's text
    // block bottom, and the paragraph's \baselineskip and \parskip (Room.runs, Room.sep, the marked compile's AXT-BODY and
    // AXT-SKIPS); the adapter reads the room so (lay/adapt.ts), never today's pixel map and its share of a pitch (borrowGap). And
    // the ink that stays beside its lines, no member's, which today never read (Room.stays: a rule or a glyph no unit owns, a QED
    // box), on the block of the line it stood beside. And a table cell's column's box, which today never read (Room.column,
    // locate/columns.ts: what TeX set in its column, every entry's, where the entries line up as the column's class sets them;
    // the owner's decision, docs/PDF-READER.md §18.13), the room a single-line cell is laid in)
    ports: ['RUN:1557-1573 columnOf', 'RUN:1677-1687 freeFor', 'RUN:1699-1729 paperTo'],
    how: 'moved',
    reads: [],
    state: L1,
  },
  {
    id: 'F.edges',
    home: 'fact',
    step: 'prepare',
    owns: ['E23:halfLead'],
    ports: ['RUN:1638-1672 edgesOf'],
    how: 'moved',
    reads: [],
    state: L1,
  },
  {
    id: 'F.breaks.tex',
    home: 'fact',
    step: 'prepare',
    owns: ['C13', 'C14:tex'],
    ports: [
      "TEX:139-198 (TeX's half of forcedBreaks)",
      "TEX:226-249 (TeX's half of paragraphBreaks)",
      'L2:2182 pieceLinesOf',
    ],
    how: 'moved',
    reads: [],
    state: L1,
  },
  {
    id: 'F.shortSkips',
    home: 'fact',
    step: 'prepare',
    owns: ['E15:tex'],
    ports: ['TEX:328-341 shortSkipsOf'],
    how: 'moved',
    reads: ['k.SHORT_SKIP 0.3', 'tex.predisplay'],
    state: L1,
  },
  {
    id: 'F.marks',
    home: 'fact',
    step: 'prepare',
    owns: ['C20', 'D10', 'D11'],
    ports: [
      'L2:1638 tailOf',
      'L2:1608 sourceEndMarks',
      'L2:1535-1561 origAfter, heldAfter',
      'L2:2029 leadMark (the page half)',
    ],
    how: 'moved',
    reads: [],
    state: L1,
  },
  {
    id: 'F.elements',
    home: 'fact',
    step: 'prepare',
    owns: ['D1', 'D3', 'D4', 'D5', 'D6', 'D7', 'B10', 'B11', 'B13', 'B14', 'A17', 'C9', 'C12:regions'],
    ports: [
      'TEX:358-378 renderingOf',
      'TEX:404-435 cropsOf (the translation-free half)',
      'L2:1757-1794 drawnAs',
      'L2:1365 unbracketed',
      'L2:1933 displayLines',
      'L2:1673 displayTouched',
      'L2:299-350 phClass2, phClassProven',
    ],
    how: 'moved',
    reads: [],
    state: L1,
  },
  {
    id: 'F.label',
    home: 'fact',
    step: 'prepare',
    owns: ['C10:box', 'B16', 'E9:carry', 'C8'],
    ports: ["TEX:543-568 the label's box", "RUN:744 headOf's glyphs", 'RUN:2050-2059 jointOf', 'L2:1107-1111 firstX0'],
    how: 'moved',
    reads: [],
    state: L1,
  },
]

/** the registry, by id */
export const RULES: Readonly<Record<RuleId, RuleSpec>> = Object.freeze(
  Object.fromEntries(SPECS.map((s) => [s.id, Object.freeze(s)])),
)
/** the registry in its order */
export const RULE_LIST: readonly RuleSpec[] = Object.freeze(SPECS)
