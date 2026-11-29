// The LLM request shapes, the prompt under context rule v1, and the reply's reading. Bodies and replies here are written
// for these tests; nothing is sent.
import { describe, expect, it } from 'vitest'
import {
  ANTHROPIC_VERSION,
  bodyOf,
  CONTEXT_RULE,
  headersOf,
  type LlmEntry,
  LLM_TARGETS,
  maxTokensOf,
  PROMPT_DIGEST,
  replyOf,
  systemOf,
} from '../../src/adapters/llm-shapes.ts'
import { UNIT_KINDS } from '../../src/adapters/llm-wire.ts'
import { MICROSOFT_TARGETS, microsoftServesTarget } from '../../src/adapters/microsoft.ts'

const haiku: LlmEntry = {
  provider: 'anthropic',
  model: 'claude-haiku-5-5',
  shape: 'anthropic-messages',
  json: 'schema',
  reasoning: { thinking: { type: 'disabled' }, effort: 'low' },
}
const routed: LlmEntry = {
  provider: 'openrouter',
  model: 'deepseek/deepseek-v4-flash',
  upstream: ['baidu'],
  shape: 'openai-chat',
  json: 'schema',
  reasoning: { reasoning: { enabled: false } },
}
const units = [
  { id: '0', kind: 'paragraph', text: 'We have <m1/>.' },
  { id: '1', text: 'See <c1/>.' },
]
const parsed = (entry: LlmEntry, maxTokens = 512) =>
  JSON.parse(bodyOf(entry, { system: 'SYS', units, maxTokens })) as Record<string, unknown>
const FORBIDDEN = ['tools', 'tool_choice', 'stream', 'metadata', 'functions']

describe('bodyOf: anthropic-messages', () => {
  it('the probe’s request: model, max_tokens, system, one user message of the units, thinking off, effort low, a JSON schema', () => {
    const b = parsed(haiku, 3_256) as {
      model: string
      max_tokens: number
      system: string
      messages: { role: string; content: string }[]
      thinking: { type: string }
      output_config: { effort: string; format: { type: string; schema: unknown } }
    }
    expect(b.model).toBe('claude-haiku-5-5')
    expect(b.max_tokens).toBe(3_256)
    expect(b.system).toBe('SYS')
    expect(b.messages).toHaveLength(1)
    expect(b.messages[0]?.role).toBe('user')
    expect(JSON.parse(b.messages[0]?.content ?? '')).toEqual({ units })
    expect(b.thinking.type).toBe('disabled')
    expect(b.output_config.effort).toBe('low')
    expect(b.output_config.format.type).toBe('json_schema')
    for (const k of FORBIDDEN) expect(b, k).not.toHaveProperty(k)
  })
  it('an entry’s reasoning or sampling never names a field of ours, nor a tool', () => {
    const b = parsed({ ...haiku, reasoning: { tools: [{ name: 'x' }], model: 'other', stream: true, effort: 'low' } })
    expect(b.model).toBe('claude-haiku-5-5')
    for (const k of FORBIDDEN) expect(b, k).not.toHaveProperty(k)
  })
})

describe('bodyOf: openai-chat', () => {
  it('a strict JSON schema, a system message, the upstream pinned with fallbacks off; the entry’s reasoning top-level', () => {
    const b = parsed(routed) as {
      response_format: { type: string; json_schema: { name: string; strict: boolean } }
      messages: { role: string; content: string }[]
      provider: unknown
      reasoning: unknown
      max_tokens: number
    }
    expect(b.response_format.type).toBe('json_schema')
    expect(b.response_format.json_schema.strict).toBe(true)
    expect(b.response_format.json_schema.name).toBe('units')
    expect(b.messages[0]).toEqual({ role: 'system', content: 'SYS' })
    expect(JSON.parse(b.messages[1]?.content ?? '')).toEqual({ units })
    expect(b.provider).toEqual({ order: ['baidu'], allow_fallbacks: false, require_parameters: true })
    expect(b.reasoning).toEqual({ enabled: false })
    expect(b.max_tokens).toBe(512)
    for (const k of FORBIDDEN) expect(b, k).not.toHaveProperty(k)
  })
  it('JSON mode where the entry says object; sampling top-level; no upstream, no routing', () => {
    const b = parsed({ ...routed, json: 'object', upstream: undefined, sampling: { temperature: 0.2 } })
    expect(b.response_format).toEqual({ type: 'json_object' })
    expect(b.temperature).toBe(0.2)
    expect(b).not.toHaveProperty('provider')
  })
})

describe('maxTokensOf', () => {
  it('256 and one a wire character, at most 16,000', () => {
    expect(maxTokensOf(3_000)).toBe(3_256)
    expect(maxTokensOf(0)).toBe(256)
    expect(maxTokensOf(20_000)).toBe(16_000)
  })
})

describe('headersOf', () => {
  it('content-type, and anthropic-version for Anthropic: nothing else', () => {
    expect(ANTHROPIC_VERSION).toBe('2023-06-01')
    expect(headersOf('anthropic-messages')).toEqual({
      'content-type': 'application/json',
      'anthropic-version': '2023-06-01',
    })
    expect(headersOf('openai-chat')).toEqual({ 'content-type': 'application/json' })
  })
})

describe('systemOf: context rule v1', () => {
  it('the title and abstract quoted as context: not the input, and no instruction about a unit', () => {
    const s = systemOf('zh-Hans', { title: 'Attention Is All You Need', abstract: 'The dominant …' })
    expect(CONTEXT_RULE).toBe('context/1')
    expect(s).toContain('Attention Is All You Need')
    expect(s).toContain('The dominant …')
    expect(s).toContain(
      "The paper's title and abstract, quoted as context: they are not part of the input, and a unit that holds the title or the abstract is translated like every other unit.",
    )
    // (the line of before, which a model read as an instruction about the title's own unit and answered with its source)
    expect(s).not.toContain('not to be translated')
    expect(s).toContain('Simplified Chinese')
  })
  it('no context, none of it; the probe’s rules', () => {
    const s = systemOf('zh-Hans', undefined)
    expect(s).not.toContain('quoted as context')
    expect(s).not.toContain('Attention')
    expect(s).toContain('<m1/> an inline formula')
    expect(s).toContain('quotation mark')
  })
  it('each unit states its kind; what translating means, by kind, in the prompt’s own words', () => {
    const s = systemOf('zh-Hans', undefined)
    expect(s).toContain('The input is a JSON object {"units": [{"id": ..., "kind": ..., "text": ...}]}.')
    expect(s).toContain("- Every unit is translated, the paper's title and every heading included.")
    expect(s).toContain(
      `- A unit of kind "${UNIT_KINDS.author}" is a person's name: write it as Simplified Chinese customarily writes a foreign person's name, in its own script where that is another script than the name's, unchanged where it is the same script.`,
    )
    expect(s).toContain(
      `- A unit of kind "${UNIT_KINDS.affiliation}" is the name of an organisation or a place: write the name Simplified Chinese has for it where it has one, else keep it as written.`,
    )
    expect(s).toContain(`- A unit of kind "${UNIT_KINDS.inknames}" holds such names: write each as above.`)
    // (the names sentence of before, scoped to the names inside a unit's text: never read as covering the author block, nor
    // a title as a name to keep)
    expect(s).toContain(
      '- Inside every other unit (running text, a heading, a caption, a table cell, a footnote, a bibliography entry), the names of models, datasets, methods, tools and people, acronyms, identifiers and code stay exactly as written: never translate, transliterate, expand or explain them; the text around them is translated.',
    )
    expect(s).not.toContain('Keep names (models, datasets, methods, tools, people)')
  })
  it('the target’s own punctuation and typography, one general sentence; a quotation mark never a bare `"`', () => {
    const s = systemOf('de', undefined)
    expect(s).toContain(
      "Write the punctuation marks, quotation marks and spacing that German uses, never the source's carried over.",
    )
    expect(s).toContain(
      'Inside a text, never write a bare " (it would end the JSON string): write a quotation mark as German writes it, or as an escaped \\".',
    )
  })
  it('a target the prompt cannot name throws; every named target is in English', () => {
    expect(() => systemOf('xx', undefined)).toThrow()
    expect(LLM_TARGETS['zh-Hans']).toBe('Simplified Chinese')
    for (const name of Object.values(LLM_TARGETS)) expect(name).toMatch(/^[\p{Script=Latin} ()-]+$/u)
  })
  it("every target a free adapter of this package names is the LLM's too, under the same tag", () => {
    // Microsoft's table and the tags it rewrites; Google's rewritten tags (its others it passes through as given); the
    // Chinese tags the hosts pass: the extension's `zh` and `zh-TW`, the reader's script tags, the website's `zh-CN`
    const tags = [...MICROSOFT_TARGETS, 'zh-Hans', 'zh-Hant', 'sr-Cyrl', 'mn-Cyrl', 'zh', 'zh-CN', 'zh-TW']
    for (const tag of tags) {
      expect(Object.hasOwn(LLM_TARGETS, tag), tag).toBe(true)
      expect(microsoftServesTarget(tag), tag).toBe(true)
    }
    for (const tag of Object.keys(LLM_TARGETS)) expect(microsoftServesTarget(tag), tag).toBe(true)
  })
  it('the prompt names Simplified and Traditional Chinese apart, by script or by region', () => {
    for (const tag of ['zh', 'zh-CN', 'zh-Hans'])
      expect(systemOf(tag, undefined), tag).toContain('into Simplified Chinese.')
    for (const tag of ['zh-TW', 'zh-Hant']) expect(systemOf(tag, undefined), tag).toContain('into Traditional Chinese.')
    expect(systemOf('sr', undefined)).toContain('into Serbian (Cyrillic).')
    expect(systemOf('sr-Latn', undefined)).toContain('into Serbian (Latin).')
    expect(systemOf('pt-PT', undefined)).toContain('into European Portuguese.')
  })
  it('a title that holds quotes and line breaks stays inside its JSON string', () => {
    const s = systemOf('de', { title: 'A "quoted"\nTitle' })
    expect(s).toContain(JSON.stringify('A "quoted"\nTitle'))
  })
  it('PROMPT_DIGEST is held: a change to the prompt is a new identity, never silent', () => {
    expect(PROMPT_DIGEST).toBe('fb64777eb9aecbb22d9f09227d3bcd226565ec595bb6967b17624deb4cf175de')
  })
})

describe('replyOf', () => {
  it('anthropic: the text blocks’ JSON by id, usage, stop', () => {
    const body = {
      content: [
        { type: 'thinking', thinking: '', signature: 's' },
        { type: 'text', text: '{"units":[{"id":"0","text":"A"}]}' },
      ],
      usage: { input_tokens: 15, output_tokens: 1 },
      stop_reason: 'end_turn',
      model: 'claude-haiku-5-5',
    }
    const r = replyOf('anthropic-messages', JSON.stringify(body))
    expect([...(r.units ?? new Map())]).toEqual([['0', 'A']])
    expect(r.usage).toEqual({ inTokens: 15, outTokens: 1, reasoningTokens: 0 })
    expect(r.stop).toBe('end')
    expect(r.upstream).toBeNull()
    expect(replyOf('anthropic-messages', JSON.stringify({ ...body, stop_reason: 'max_tokens' })).stop).toBe('length')
    expect(
      replyOf('anthropic-messages', JSON.stringify({ ...body, stop_reason: 'model_context_window_exceeded' })).stop,
    ).toBe('length')
    // (documented: the Messages API's stop reason `refusal`, the model declining the text on a 200)
    expect(replyOf('anthropic-messages', JSON.stringify({ ...body, stop_reason: 'refusal' })).stop).toBe('refusal')
    expect(replyOf('anthropic-messages', JSON.stringify({ ...body, stop_reason: 'pause_turn' })).stop).toBe('other')
    const thinking = {
      ...body,
      usage: { input_tokens: 15, output_tokens: 9, output_tokens_details: { thinking_tokens: 8 } },
    }
    expect(replyOf('anthropic-messages', JSON.stringify(thinking)).usage).toEqual({
      inTokens: 15,
      outTokens: 9,
      reasoningTokens: 8,
    })
  })
  it('openai-chat: the message content, usage with reasoning, the finish reason, the upstream', () => {
    const body = {
      provider: 'Baidu',
      choices: [
        { message: { content: '{"units":[{"id":"1","text":"B"},{"id":"1","text":"C"}]}' }, finish_reason: 'stop' },
      ],
      usage: { prompt_tokens: 20, completion_tokens: 5, completion_tokens_details: { reasoning_tokens: 2 } },
    }
    const r = replyOf('openai-chat', JSON.stringify(body))
    expect([...(r.units ?? new Map())]).toEqual([['1', 'B']])
    expect(r.usage).toEqual({ inTokens: 20, outTokens: 5, reasoningTokens: 2 })
    expect(r.stop).toBe('end')
    expect(r.upstream).toBe('Baidu')
    const cut = { ...body, choices: [{ ...body.choices[0], finish_reason: 'length' }] }
    expect(replyOf('openai-chat', JSON.stringify(cut)).stop).toBe('length')
  })
  it('openai-chat: an empty content with the JSON in reasoning_content (Qwen3 on Workers AI) is read', () => {
    const body = {
      choices: [
        { message: { content: null, reasoning_content: '{"units":[{"id":"0","text":"A"}]}' }, finish_reason: 'stop' },
      ],
      usage: { prompt_tokens: 1, completion_tokens: 1 },
    }
    expect([...(replyOf('openai-chat', JSON.stringify(body)).units ?? new Map())]).toEqual([['0', 'A']])
  })
  it('a text that is not JSON, or lacks units, reads no units; its usage still read', () => {
    const notJson = {
      content: [{ type: 'text', text: 'Sure! Here you go' }],
      usage: { input_tokens: 3, output_tokens: 4 },
      stop_reason: 'end_turn',
    }
    const r = replyOf('anthropic-messages', JSON.stringify(notJson))
    expect(r.units).toBeNull()
    expect(r.usage).toEqual({ inTokens: 3, outTokens: 4, reasoningTokens: 0 })
    const noUnits = { ...notJson, content: [{ type: 'text', text: '{"translations":[]}' }] }
    expect(replyOf('anthropic-messages', JSON.stringify(noUnits)).units).toBeNull()
    const nothing = replyOf('openai-chat', '<html>')
    expect(nothing).toEqual({ units: null, usage: null, stop: 'other', upstream: null })
  })
})
