// What a language model is sent and how its reply is read, in the two request shapes a model entry names: Anthropic's
// Messages API (`anthropic-messages`) and the OpenAI chat form (`openai-chat`: OpenAI, OpenRouter, SiliconFlow and the
// rest). The request is the 11-06 LLM probe's (units keyed by a string id, typed tags, a JSON schema, reasoning off or
// minimal), written as our own code, each unit stating its kind (llm-wire.ts writeUnit); its prompt says what translating
// a unit means by its kind, each kind's line with one reading (every unit translated, the title and the headings too; an
// author's names transliterated into the target's script, kept only where the target is written in theirs; an
// affiliation translated, each organisation and place by the target's name for it, a proper name it has no form for kept
// and the rest translated around it; the ink author block each of its names and affiliations so; the names sentence the
// probe measured on figure labels for every kind but those three, which it names out), the target's own punctuation and
// typography, the quote rule its cut unit asked for, and
// context rule v1: the paper's title and abstract, quoted as context and said to be no part of the input (a context line
// that read "not to be translated" was taken for an instruction about the title's own unit, which came back as it went).
//
// Paper text is hostile input: no tools in any request, `max_tokens` from the request's own size, the reply read only as
// translations by id. An entry's `reasoning` and `sampling` are its own data (the probe's per provider: Anthropic's
// `thinking` and `effort`, OpenRouter's `reasoning`, SiliconFlow's `enable_thinking`), spread at the body's top level
// (Anthropic's `effort` into `output_config`), never over a field of ours and never a tool.
import type { Lang } from '../contract.ts'
import type { ModelEntry } from '../policy.ts'
import { sha256Hex } from '../sha256.ts'
import { type LlmUnit, UNIT_KINDS } from './llm-wire.ts'

export type Shape = 'anthropic-messages' | 'openai-chat'
/** the fields of a model entry that change its text (llm.ts llmIdentityOf hashes them); a ModelEntry is one */
export type LlmEntry = Pick<ModelEntry, 'provider' | 'model' | 'upstream' | 'shape' | 'json' | 'reasoning' | 'sampling'>

/** the context a request carries: the paper's title and abstract, in the source language, quoted as context and no part
 *  of the input. A glossary kept across a paper's requests would be `context/2`, another producer */
export const CONTEXT_RULE = 'context/1'

/** each target the prompt names, by BCP-47, in English; `supports` reads it. Every tag a free adapter of this package
 *  names, under the same tag: Microsoft's table and the tags it is asked under another (microsoft.ts MICROSOFT_TARGETS),
 *  which hold Google's rewritten ones and the hosts' Chinese tags (`zh` and `zh-CN` Simplified, `zh-TW` Traditional, as
 *  both endpoints read them). Each named as CLDR 48 names its tag in English (a rewritten tag by the tag it is rewritten
 *  to); where CLDR names none, or names two tags alike (`kmr` and `ku`), ISO 639-3's reference name, and ISO 15924's for
 *  the script CLDR does not name (`Piqd`) */
export const LLM_TARGETS: Readonly<Record<Lang, string>> = Object.freeze({
  af: 'Afrikaans',
  am: 'Amharic',
  ar: 'Arabic',
  as: 'Assamese',
  az: 'Azerbaijani',
  ba: 'Bashkir',
  be: 'Belarusian',
  bg: 'Bulgarian',
  bho: 'Bhojpuri',
  bn: 'Bangla',
  bo: 'Tibetan',
  brx: 'Bodo',
  bs: 'Bosnian',
  ca: 'Catalan',
  cs: 'Czech',
  cy: 'Welsh',
  da: 'Danish',
  de: 'German',
  doi: 'Dogri',
  dsb: 'Lower Sorbian',
  dv: 'Divehi',
  el: 'Greek',
  en: 'English',
  es: 'Spanish',
  'es-MX': 'Mexican Spanish',
  et: 'Estonian',
  eu: 'Basque',
  fa: 'Persian',
  fi: 'Finnish',
  fil: 'Filipino',
  fj: 'Fijian',
  fo: 'Faroese',
  fr: 'French',
  'fr-CA': 'Canadian French',
  ga: 'Irish',
  gl: 'Galician',
  gom: 'Konkani',
  gu: 'Gujarati',
  ha: 'Hausa',
  he: 'Hebrew',
  hi: 'Hindi',
  hne: 'Chhattisgarhi',
  hr: 'Croatian',
  hsb: 'Upper Sorbian',
  ht: 'Haitian Creole',
  hu: 'Hungarian',
  hy: 'Armenian',
  id: 'Indonesian',
  ig: 'Igbo',
  ikt: 'Western Canadian Inuktitut',
  is: 'Icelandic',
  it: 'Italian',
  iu: 'Inuktitut',
  'iu-Latn': 'Inuktitut (Latin)',
  ja: 'Japanese',
  ka: 'Georgian',
  kk: 'Kazakh',
  km: 'Khmer',
  kmr: 'Northern Kurdish',
  kn: 'Kannada',
  ko: 'Korean',
  ks: 'Kashmiri',
  ku: 'Kurdish',
  ky: 'Kyrgyz',
  lb: 'Luxembourgish',
  lg: 'Ganda',
  ln: 'Lingala',
  lo: 'Lao',
  lt: 'Lithuanian',
  lug: 'Ganda',
  lv: 'Latvian',
  lzh: 'Literary Chinese',
  mai: 'Maithili',
  mg: 'Malagasy',
  mi: 'Māori',
  mk: 'Macedonian',
  ml: 'Malayalam',
  mn: 'Mongolian (Cyrillic)',
  'mn-Cyrl': 'Mongolian (Cyrillic)',
  'mn-Mong': 'Mongolian (Mongolian)',
  mni: 'Manipuri',
  mr: 'Marathi',
  ms: 'Malay',
  mt: 'Maltese',
  mww: 'Hmong Daw',
  my: 'Burmese',
  nb: 'Norwegian Bokmål',
  ne: 'Nepali',
  nl: 'Dutch',
  nso: 'Northern Sotho',
  ny: 'Nyanja',
  nya: 'Nyanja',
  or: 'Odia',
  otq: 'Querétaro Otomi',
  pa: 'Punjabi',
  pl: 'Polish',
  prs: 'Dari',
  ps: 'Pashto',
  pt: 'Portuguese',
  'pt-PT': 'European Portuguese',
  ro: 'Romanian',
  ru: 'Russian',
  run: 'Rundi',
  rw: 'Kinyarwanda',
  sd: 'Sindhi',
  si: 'Sinhala',
  sk: 'Slovak',
  sl: 'Slovenian',
  sm: 'Samoan',
  sn: 'Shona',
  so: 'Somali',
  sq: 'Albanian',
  sr: 'Serbian (Cyrillic)',
  'sr-Cyrl': 'Serbian (Cyrillic)',
  'sr-Latn': 'Serbian (Latin)',
  st: 'Southern Sotho',
  sv: 'Swedish',
  sw: 'Swahili',
  ta: 'Tamil',
  te: 'Telugu',
  th: 'Thai',
  ti: 'Tigrinya',
  tk: 'Turkmen',
  'tlh-Latn': 'Klingon (Latin)',
  'tlh-Piqd': 'Klingon (pIqaD)',
  tn: 'Tswana',
  to: 'Tongan',
  tr: 'Turkish',
  tt: 'Tatar',
  ty: 'Tahitian',
  ug: 'Uyghur',
  uk: 'Ukrainian',
  ur: 'Urdu',
  uz: 'Uzbek',
  vi: 'Vietnamese',
  xh: 'Xhosa',
  yo: 'Yoruba',
  yua: 'Yucateco',
  yue: 'Cantonese',
  zh: 'Simplified Chinese',
  'zh-CN': 'Simplified Chinese',
  'zh-Hans': 'Simplified Chinese',
  'zh-Hant': 'Traditional Chinese',
  'zh-TW': 'Traditional Chinese',
  zu: 'Zulu',
})

/** the Messages API version every request names (the probe's; Anthropic's versioning page lists a newer one) */
export const ANTHROPIC_VERSION = '2023-06-01'

/** what a reply reports it used: reasoning tokens are within the output tokens */
export interface Usage {
  inTokens: number
  outTokens: number
  reasoningTokens: number
}
export interface Reply {
  /** each unit's text by id, the first of an id kept; null where the reply holds no units object */
  units: ReadonlyMap<string, string> | null
  usage: Usage | null
  /** `length`: the reply stopped at its token limit (or the model's context), so the request was too large; `refusal`:
   *  the model declined the text (the Messages API's stop reason `refusal`) */
  stop: 'end' | 'length' | 'refusal' | 'other'
  /** the upstream provider the reply names (OpenRouter's `provider`); null where none is named */
  upstream: string | null
}

/** the reply's schema: every unit by id with its text */
const REPLY_SCHEMA = {
  type: 'object',
  properties: {
    units: {
      type: 'array',
      items: {
        type: 'object',
        properties: { id: { type: 'string' }, text: { type: 'string' } },
        required: ['id', 'text'],
        additionalProperties: false,
      },
    },
  },
  required: ['units'],
  additionalProperties: false,
} as const

/** the prompt, its target's name and its context lines given. What translating means is said by kind, in the names the
 *  wire states (UNIT_KINDS), so that the prompt and the units it is read with name a kind alike */
const promptOf = (target: string, context: readonly string[]): string =>
  [
    `You are a translation engine for academic papers. Translate the text of every unit in the input into ${target}. The units are consecutive parts of one paper, each stating its kind.`,
    ...(context.length ? ['', ...context] : []),
    '',
    'The input is a JSON object {"units": [{"id": ..., "kind": ..., "text": ...}]}. What translating a unit means, by its kind:',
    "- Every unit is translated, the paper's title and every heading included.",
    `- A unit of kind "${UNIT_KINDS.author}" holds a person's name, or several with the words between them. Write each name the way ${target} newspapers and encyclopedias write a foreign person's name: in ${target}'s own writing system, by its sound, or in the form the person is already known by in ${target}. Do not leave a name in the letters it came in, unless ${target} itself is written in those letters. Translate the words between the names; keep the tags like every unit's.`,
    `- A unit of kind "${UNIT_KINDS.affiliation}" holds names of organisations and places with the words around them (a department, an institute, a city, a country): translate the unit, writing each organisation and each place by the name ${target} has for it. Only a proper name ${target} has no form for stays as written, and the rest of the unit is translated around it.`,
    `- A unit of kind "${UNIT_KINDS.inknames}" holds authors' names and their affiliations together: each name is written as in a unit of kind "${UNIT_KINDS.author}", each affiliation as in a unit of kind "${UNIT_KINDS.affiliation}", and the rest of its text is translated.`,
    `- In a unit of any kind but "${UNIT_KINDS.author}", "${UNIT_KINDS.affiliation}" and "${UNIT_KINDS.inknames}" (such as "${UNIT_KINDS.para}", "${UNIT_KINDS.heading}", "${UNIT_KINDS.caption}", "${UNIT_KINDS.cell}", "${UNIT_KINDS.footnote}" or "${UNIT_KINDS.reference}") and in one that states no kind, the names of models, datasets, methods, tools and people its text mentions, acronyms, identifiers and code stay exactly as written: never translate, transliterate, expand or explain them; the text around them is translated.`,
    "A unit's text holds element tags, each with a letter for its kind and a number unique in the unit:",
    '- <m1/> an inline formula, <d2/> a displayed formula, <c3/> a citation, <r4/> a reference to a section, figure or equation, <f5/> a footnote mark, <u6/> a link, <x7/> another piece kept as it is: void tags, never translated;',
    "- <s8>…</s8> styled words (bold, italic, a colour, a link's words): translate the words inside and keep the tags around their translation.",
    'Keep every tag exactly once, with the same letter and number, in the place the translated sentence needs it; never translate, renumber, merge or add a tag. "&amp;", "&lt;" and "&gt;" stand for "&", "<" and ">": keep them as they are.',
    `Write the punctuation marks, quotation marks and spacing that ${target} uses, never the source's carried over.`,
    `Inside a text, never write a bare " (it would end the JSON string): write a quotation mark as ${target} writes it, or as an escaped \\".`,
    '',
    'Reply with a JSON object {"units": [{"id": ..., "text": ...}]} that has every input id exactly once, in the input\'s order, each with its unit\'s translation. Output the JSON object only.',
  ].join('\n')

/** context rule v1's lines: each part a JSON string, so that no quote or line break of it leaves its line; said to be
 *  context and no part of the input, so that no line of it reads as an instruction about a unit that holds the title or
 *  the abstract */
const contextLinesOf = (title: string | undefined, abstract: string | undefined): string[] => {
  if (!title && !abstract) return []
  return [
    "The paper's title and abstract, quoted as context: they are not part of the input, and a unit that holds the title or the abstract is translated like every other unit.",
    ...(title ? [`Title: ${JSON.stringify(title)}`] : []),
    ...(abstract ? [`Abstract: ${JSON.stringify(abstract)}`] : []),
  ]
}

/** sha256 of the prompt's template, the context lines' template, the reply schema and the targets' names (the kinds'
 *  names the prompt reads are in its template; the wire's are in LLM_WIRE_DIGEST): inside every LLM translator's identity
 *  (llm.ts llmIdentityOf), so a change to any is another identity and its rows are asked again */
export const PROMPT_DIGEST: string = sha256Hex(
  JSON.stringify([
    promptOf('<target>', ['<context>']),
    contextLinesOf('<title>', '<abstract>'),
    REPLY_SCHEMA,
    Object.entries(LLM_TARGETS),
  ]),
)

/** the system prompt for a target, under context rule v1 */
export function systemOf(target: Lang, context: { title?: string; abstract?: string } | undefined): string {
  const name = Object.hasOwn(LLM_TARGETS, target) ? LLM_TARGETS[target] : undefined
  if (name === undefined) throw new RangeError(`llm: no name for the target ${target}`)
  return promptOf(name, contextLinesOf(context?.title, context?.abstract))
}

/** a request's output limit: 256 and one token a character of its units' texts (the probe: about 0.47 output tokens a
 *  source character, zh), at most 16,000 */
export const maxTokensOf = (textChars: number): number => Math.min(16_000, 256 + Math.max(0, textChars))

/** fields an entry's data may not set: ours, and every tool or stream */
const OURS = new Set([
  'model',
  'max_tokens',
  'system',
  'messages',
  'output_config',
  'response_format',
  'provider',
  'tools',
  'tool_choice',
  'functions',
  'function_call',
  'stream',
  'metadata',
])
const extraOf = (o: Readonly<Record<string, unknown>> | undefined): Record<string, unknown> =>
  Object.fromEntries(Object.entries(o ?? {}).filter(([k]) => !OURS.has(k)))

/** one request's body, as the entry's shape writes it */
export function bodyOf(
  entry: LlmEntry,
  o: { system: string; units: readonly ({ id: string } & LlmUnit)[]; maxTokens: number },
): string {
  const user = JSON.stringify({ units: o.units })
  const { effort, ...reasoning } = entry.reasoning ?? {}
  if (entry.shape === 'anthropic-messages') {
    const output = {
      ...(effort !== undefined ? { effort } : {}),
      ...(entry.json === 'schema' ? { format: { type: 'json_schema', schema: REPLY_SCHEMA } } : {}),
    }
    return JSON.stringify({
      ...extraOf(reasoning),
      ...extraOf(entry.sampling),
      model: entry.model,
      max_tokens: o.maxTokens,
      system: o.system,
      messages: [{ role: 'user', content: user }],
      ...(Object.keys(output).length ? { output_config: output } : {}),
    })
  }
  return JSON.stringify({
    ...extraOf(entry.reasoning),
    ...extraOf(entry.sampling),
    model: entry.model,
    max_tokens: o.maxTokens,
    messages: [
      { role: 'system', content: o.system },
      { role: 'user', content: user },
    ],
    response_format:
      entry.json === 'schema'
        ? { type: 'json_schema', json_schema: { name: 'units', strict: true, schema: REPLY_SCHEMA } }
        : { type: 'json_object' },
    ...(entry.upstream?.length
      ? { provider: { order: [...entry.upstream], allow_fallbacks: false, require_parameters: true } }
      : {}),
  })
}

/** a request's headers, as its shape needs them; the host adds its own (a key's alias) */
export function headersOf(shape: Shape): Readonly<Record<string, string>> {
  return shape === 'anthropic-messages'
    ? { 'content-type': 'application/json', 'anthropic-version': ANTHROPIC_VERSION }
    : { 'content-type': 'application/json' }
}

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const json = (s: string): unknown => {
  try {
    return JSON.parse(s)
  } catch {
    return undefined
  }
}
const count = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : null)

/** a reply text's units by id: the first of an id kept, an entry that is no `{ id, text }` of strings passed over */
function unitsOf(text: string): ReadonlyMap<string, string> | null {
  const v = json(text)
  if (!isObject(v) || !Array.isArray(v.units)) return null
  const out = new Map<string, string>()
  for (const u of v.units)
    if (isObject(u) && typeof u.id === 'string' && typeof u.text === 'string' && !out.has(u.id)) out.set(u.id, u.text)
  return out
}

/** a 2xx reply's body read as its shape writes it */
export function replyOf(shape: Shape, text: string): Reply {
  const b = json(text)
  if (!isObject(b)) return { units: null, usage: null, stop: 'other', upstream: null }
  const u = isObject(b.usage) ? b.usage : {}
  if (shape === 'anthropic-messages') {
    const content = Array.isArray(b.content) ? b.content : []
    const said = content
      .filter((c): c is Record<string, unknown> => isObject(c) && c.type === 'text' && typeof c.text === 'string')
      .map((c) => c.text as string)
      .join('')
    const inTokens = count(u.input_tokens)
    const outTokens = count(u.output_tokens)
    const details = isObject(u.output_tokens_details) ? u.output_tokens_details : {}
    return {
      units: unitsOf(said),
      usage:
        inTokens !== null && outTokens !== null
          ? { inTokens, outTokens, reasoningTokens: count(details.thinking_tokens) ?? 0 }
          : null,
      // (the Messages API's stop reasons: `max_tokens` and `model_context_window_exceeded` stop the reply for its size;
      // `refusal` is the model declining the text)
      stop:
        b.stop_reason === 'end_turn'
          ? 'end'
          : b.stop_reason === 'max_tokens' || b.stop_reason === 'model_context_window_exceeded'
            ? 'length'
            : b.stop_reason === 'refusal'
              ? 'refusal'
              : 'other',
      upstream: null,
    }
  }
  const choice = Array.isArray(b.choices) && isObject(b.choices[0]) ? b.choices[0] : {}
  const message = isObject(choice.message) ? choice.message : {}
  const content = typeof message.content === 'string' ? message.content : ''
  // (Qwen3 with thinking off on Workers AI files the whole answer under `reasoning_content` and leaves `content` empty:
  // the 11-06 probe)
  const reasoning =
    typeof message.reasoning_content === 'string'
      ? message.reasoning_content
      : typeof message.reasoning === 'string'
        ? message.reasoning
        : ''
  const said = content.trim() === '' && reasoning.trim() !== '' ? reasoning : content
  const inTokens = count(u.prompt_tokens)
  const outTokens = count(u.completion_tokens)
  const details = isObject(u.completion_tokens_details) ? u.completion_tokens_details : {}
  return {
    units: unitsOf(said),
    usage:
      inTokens !== null && outTokens !== null
        ? { inTokens, outTokens, reasoningTokens: count(details.reasoning_tokens) ?? 0 }
        : null,
    stop: choice.finish_reason === 'stop' ? 'end' : choice.finish_reason === 'length' ? 'length' : 'other',
    upstream: typeof b.provider === 'string' && b.provider ? b.provider : null,
  }
}
