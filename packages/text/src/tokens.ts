// What a word of a short text is (docs/PDF-READER.md §18.72, R1): the engine keeps a table's cell or a figure's text that holds
// no ordinary word (instrument/language.ts), and the reader's glance asks for none (glance/read.ts). No word list
/** what text set in a code face stands as among a text's characters (a code element, a \texttt group): no word holds it */
export const CODE = '\ue000'
const IS_LETTER = /\p{L}/u
const IS_DIGIT = /\p{Nd}/u
/** a token's edges: what is neither a letter, a digit nor code ("(ours)", "Avg.", "+schema", "[CLS]") */
export const EDGES = /^[^\p{L}\p{Nd}\ue000]+|[^\p{L}\p{Nd}\ue000]+$/gu
/** what joins the parts of one token: a hyphen (and its Unicode forms, an en dash), a slash, a plus, a bracket */
export const JOINERS = /[-\u2010\u2011\u2013/+()[\]]/
/** an apostrophe inside a word ("model's", "VGG's"): part of it */
const APOSTROPHES = /['\u2019]/g

/** a part of a token between joiners: a digit in it; two letters or more all capitals; a capital after a letter where the part
 *  is not title case (MedQA, iPhone, CNNs, McDonald); one letter alone; else a word (lower case or title case, of any script,
 *  one with no case among them) */
function partKind(p: string): 'digit' | 'capitals' | 'inner' | 'one' | 'word' | 'none' {
  if (IS_DIGIT.test(p)) return 'digit'
  const letters = [...p].filter((c) => IS_LETTER.test(c))
  if (!letters.length) return 'none'
  if (letters.length === 1) return 'one'
  if (letters.every((c) => c !== c.toLowerCase() && c === c.toUpperCase())) return 'capitals'
  if (/\p{L}\p{Lu}/u.test(p) && !/^\p{Lu}[^\p{Lu}]*$/u.test(p)) return 'inner'
  return 'word'
}

/** a token's class (R1's exact reading, PDF-READER §18.72):
 *  - `symbol`: no letter and no digit once its edges are off, or one letter alone (a variable, a label: "B", "N+");
 *  - `number`: it holds a digit (79.86, 4,099, Qwen3-4B, 18-layer, test1);
 *  - `identifier`: it holds text set in a code face; or an underscore; or a dot between two letters (torch.nn, Aes.Qual, s.e.);
 *    or, cut at its joiners (- / + ( ) [ ]), one part of it is all capitals of two letters or more, holds a capital after a
 *    letter (not title case), holds a digit or is one letter (Lean-GAP, MNLI-(m/mm), T(s), w/o); or, with no joiner, it is
 *    all capitals of two letters or more (AULC, BLEU) or holds a capital after a letter (MedQA, CaseHOLD, DeepSeek);
 *  - `word`: anything else: lower case or title case letters (Avg., Recovery, Self-Attention, Precision/Recall, Gemini) */
export function tokenKind(token: string): 'symbol' | 'number' | 'identifier' | 'word' {
  const t = token.replace(EDGES, '')
  if (!t || ![...t].some((c) => IS_LETTER.test(c) || IS_DIGIT.test(c) || c === CODE)) return 'symbol'
  if (IS_DIGIT.test(t)) return 'number'
  if (t.includes(CODE) || t.includes('_') || /\p{L}\.\p{L}/u.test(t)) return 'identifier'
  const parts = t.split(JOINERS).filter((x) => x.length)
  if (parts.length > 1)
    return parts.some(
      (x) => partKind(x.replace(APOSTROPHES, '')) !== 'word' && partKind(x.replace(APOSTROPHES, '')) !== 'none',
    )
      ? 'identifier'
      : 'word'
  const k = partKind(t.replace(APOSTROPHES, ''))
  return k === 'one' || k === 'none' ? 'symbol' : k === 'capitals' || k === 'inner' ? 'identifier' : 'word'
}
