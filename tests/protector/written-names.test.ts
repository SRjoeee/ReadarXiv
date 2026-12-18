// A babel name a paper writes itself, on the HTML page: a heading block states that it is one (pipeline/units.ts, the
// contract's `kind`), and the chain answers one whose whole text is a name ("Abstract", "References", a theorem's run-in
// "Proof.") by the target's word, asking no translator (packages/translate written.ts). Over the repository's fixtures, offline:
// every such heading through the chain with an endpoint that fails any request, its row written back as the protector's wire
// and rehydrated: the word in the heading's own markup. And every block that is no heading states no kind, as before.
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { chainOf, type Fetch, google, microsoft, type Result, writtenName } from '@readarxiv/translate'
import { describe, expect, it } from 'vitest'
import { extract } from '@/core/extractor'
import type { Segment } from '@/core/pipeline/batches'
import { unitOfSegment } from '@/core/pipeline/units'
import { rehydrate, serialize } from '@/core/protector'
import { wireOfContent } from '@/core/protector/units'

const FIXTURES = join(import.meta.dirname, '../fixtures/arxiv')
const none: Fetch = async () => {
  throw new Error('no network')
}
const WORDS: Record<string, Record<string, string>> = {
  'zh-Hans': { abstract: '摘要', ref: '参考文献', appendix: '附录', contents: '目录', proof: '证明', index: '索引' },
  de: { abstract: 'Zusammenfassung', ref: 'Literatur', appendix: 'Anhang', contents: 'Inhaltsverzeichnis', proof: 'Beweis', index: 'Index', glossary: 'Glossar' },
}

/** what the fixtures hold of them, by key (the test reads something, and what) */
const held: Record<string, number> = {}

describe('the headings of the fixture pages that are babel names', () => {
  const files = readdirSync(FIXTURES).filter(f => f.endsWith('.html')).sort()
  const chain = chainOf()
  for (const f of files) {
    it(`${f}: each answered by the target’s word with no request, on both wires, the word set in the heading’s own markup`, async () => {
      const doc = new DOMParser().parseFromString(readFileSync(join(FIXTURES, f), 'utf8'), 'text/html')
      for (const b of extract(doc)) {
        if (b.kind !== 'text') continue
        const tags = serialize(b.el, 'tags')
        const stated = unitOfSegment({ id: 'b', text: tags.text, block: b, protected: tags } satisfies Segment, 'tags').unit
        // (a heading states its kind and no other block states one)
        expect(stated.kind, b.unit).toBe(b.unit === 'title' ? 'heading' : undefined)
        const key = writtenName(stated)
        if (!key) continue
        const own = (b.el.textContent ?? '').replace(/\s+/g, ' ').trim()
        held[key] = (held[key] ?? 0) + 1
        for (const format of ['tags', 'markers'] as const) {
          const p = format === 'tags' ? tags : serialize(b.el, format)
          const from = unitOfSegment({ id: 'b', text: p.text, block: b, protected: p }, format)
          expect(writtenName(from.unit), format).toBe(key)
          for (const target of ['zh-Hans', 'de']) {
            const t = format === 'markers' ? microsoft({ fetch: none }) : google({ fetch: none })
            const results: Result[] = []
            for await (const r of chain.translate([from.unit], target, { translators: [t] })) results.push(r)
            const r = results[0] as Result
            const want = WORDS[target]?.[key]
            // (a name the target has no word for is the translators': here an endpoint that fails)
            expect(r.ok && r.by, `${key} ${target}`).toBe(want ? 'self' : false)
            if (!r.ok || !want) continue
            const back = rehydrate(wireOfContent(r.content, from).wire, p, doc)
            const word = own === own.toUpperCase() ? want.toLocaleUpperCase(target) : want
            expect((back.textContent ?? '').replace(/\s+/g, ' ').trim(), `${key} ${target}`).toBe(`${word}${/[.:]$/.exec(own)?.[0] ?? ''}`)
          }
        }
      }
    })
  }
  it('the fixtures hold such headings', () => {
    expect(held).toEqual({ abstract: 11, ref: 11, proof: 139, index: 1, glossary: 1 })
  })
})
