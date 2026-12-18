// @readarxiv/translate: the translator contract, its adapters and the chain that falls back between them
// (DESIGN §8). A host makes one chain, `chainOf(ports)`, and translates through it; a row is keyed
// by `identityOf(translators)` besides unit id and target. A host that chooses among producers reads its translation policy
// with `parsePolicy` (a stored one with `readPolicy`; a refusal as data, `PolicyIssue`, worded by the host from its code),
// gives its models' checks as `passing`, asks `plan` what to translate
// next and `select` what to serve. A host that asks a language model
// makes it with `llm` over its own fetch and a spend port its ledger answers, classifies a refusal with `refusalOf`,
// picks a key with `pick` and judges a model's check with `checkOf`.

/** What `@readarxiv/translate` is for: the translator contract, its adapters and the chain that falls back between them */
export const TRANSLATE_PURPOSE =
  'the translator contract, its adapters and the chain that falls back between them' as const

export { ACCEPT_DIGEST, accept, asOut, projectionOf, type Refusal, validSentences } from './accept.ts'
export { askedOf, NESTED_KIND, unitInOf } from './bundle.ts'
export { chainOf, identityOf, keyOf, realClock, rowContextOf } from './chain.ts'
export { sha256Hex } from './sha256.ts'
export { plan, type Step } from './plan.ts'
export {
  type Dropped,
  effectiveOf,
  type FreeEntry,
  issueLineOf,
  type KeyEntry,
  type ModelCheck,
  type ModelEntry,
  POLICY_DEFAULTS,
  POLICY_ISSUE_CODES,
  type Passing,
  type Policy,
  type PolicyIssue,
  type PolicyIssueCode,
  type PolicyIssueParams,
  type PolicyPath,
  PolicySchema,
  parsePolicy,
  type QuotaGroup,
  type QuotaLimit,
  readPolicy,
  type TargetPolicy,
  targetPolicyOf,
} from './policy.ts'
export { type Generation, type ProducerId, producerIdentityOf, producerKindOf } from './producers.ts'
export { select } from './select.ts'
export { bodyShapeOf, type Refusal as ModelRefusal, type RefusalClass, refusalOf } from './refusals.ts'
export { type PickState, pick } from './pick.ts'
export {
  type CheckSample,
  CheckSampleSchema,
  checkAgainstOf,
  checkOf,
  sampleDigestOf,
  type Unchanged,
} from './check.ts'
export {
  type Adapter,
  adapterOf,
  type Chain,
  type Clock,
  type ElKind,
  Fault,
  type FaultCode,
  type Glossary,
  type Fetch,
  type FetchInit,
  type FetchReply,
  type Gate,
  type Lang,
  type Limits,
  type Note,
  type OutPiece,
  type PaperContext,
  type Piece,
  type Ports,
  type Remedy,
  type Result,
  type Sentences,
  type Signal,
  type SpanStyle,
  type Store,
  type TranslateOptions,
  type Translator,
  type UnconfiguredCode,
  type UnitIn,
  type Why,
} from './contract.ts'
export { WRITTEN_DIGEST, writtenName, writtenRow } from './written.ts'
export { type ChromeApi, type ChromeOptions, type ChromeSession, chrome, chromeTarget } from './adapters/chrome.ts'
export { type GoogleOptions, google, tagsWire } from './adapters/google.ts'
export { type MicrosoftOptions, microsoft, microsoftServesTarget } from './adapters/microsoft.ts'
export {
  type Held,
  LLM_LIMITS,
  type LlmOptions,
  llm,
  llmIdentityOf,
  type Settlement,
  SPEND_MS,
  type Spend,
  type Ticket,
} from './adapters/llm.ts'
export { CONTEXT_RULE, type LlmEntry, LLM_TARGETS, type Usage } from './adapters/llm-shapes.ts'
