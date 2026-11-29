import { describe, expect, it } from 'vitest'
import * as engine from '../src/index.ts'
import { ENGINE_PURPOSE } from '../src/index.ts'

describe('@readarxiv/engine', () => {
  it('states what the package is for', () => {
    expect(ENGINE_PURPOSE).toBe(
      'source, marks, ink, align, locate, wrap, bundle and prepare: a paper in, its bundle out',
    )
  })
  it('exports the refusal the back half throws, so that a caller of prepareBack itself tells a refused paper by its reason', () => {
    // (the review round: prepareBack refuses a paper none of whose pages holds a placed source unit, `no-source`, by throwing;
    // prepare returns it as the paper's end, and a direct caller of the back half (the lab's tools) reads it as the same class)
    const Refusal = (engine as Record<string, unknown>).PrepareRefusal as
      | (new (
          why: string,
          message: string,
        ) => Error & { why: string })
      | undefined
    expect(typeof Refusal).toBe('function')
    expect(new Refusal!('no-source', 'none placed')).toMatchObject({ why: 'no-source', message: 'none placed' })
  })
  it('runs in Node, with no DOM', () => {
    expect('document' in globalThis).toBe(false)
  })
})
