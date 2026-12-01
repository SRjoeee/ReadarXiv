// The extension gives the reader its history (PDF-READER §11.9 "The way back"; the lead's ruling on the framed probe,
// 2026-11-27): in its own tab and in its frame over arXiv's PDF page alike, the reader's entries under the page's history; and
// the reader's ordinary way out of the frame first steps back over them, so that none lingers in arXiv's page's history
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { HistoryEntry } from '@readarxiv/reader'
import { leaveReader } from '@/pdf-reader/host/links'
import { readerHistory } from '@/pdf-reader/host/history'
import { extensionHost } from '@/pdf-reader/host/v2'

const entry = (n: number): HistoryEntry => ({ v: 1, n, place: { page: n + 1, at: 0.25, side: 'right' }, light: null })

afterEach(() => {
  history.replaceState(null, '')
  vi.restoreAllMocks()
})

describe('the extension\'s history for the reader', () => {
  it('is the page\'s own, one for the page, wherever the reader runs (its own tab, its frame)', () => {
    const h = readerHistory()
    expect(readerHistory()).toBe(h)
    h.mark(entry(0))
    h.push(entry(1))
    expect(history.state).toEqual({ axt: entry(1) })
    expect(h.current()).toEqual(entry(1))
  })

  it('the way out of the frame steps back over the reader\'s entries before it asks arXiv\'s page to take the frame away', async () => {
    const h = readerHistory()
    h.mark(entry(0))
    h.push(entry(1))
    h.push(entry(2))
    const order: string[] = []
    window.addEventListener('popstate', () => order.push(`landed ${(history.state as { axt?: HistoryEntry } | null)?.axt?.n}`), { once: true })
    vi.spyOn(window.parent, 'postMessage').mockImplementation(((m: unknown) => void order.push(`close ${(m as { type: string }).type}`)) as never)
    await leaveReader()
    expect(order).toEqual(['landed 0', 'close axt-pdf-reader-close'])
  })

  it('with no entry of the reader\'s, closes at once', async () => {
    const posted = vi.spyOn(window.parent, 'postMessage').mockImplementation(() => {})
    await leaveReader()
    expect(posted).toHaveBeenCalledWith({ type: 'axt-pdf-reader-close' }, 'https://arxiv.org')
  })
})

describe('the extension\'s host gives the reader that history (link previews\' H1)', () => {
  it('its Host\'s history is the page\'s one history, in its own tab and its frame alike; its fetch reads no new origin', async () => {
    const host = extensionHost({
      api: 'https://readarxiv.com',
      loopback: false,
      pdf: (ref) => `https://arxiv.org/pdf/${ref}`,
      prefs: { read: async () => null, write: async () => {}, watch: () => () => {} } as never,
      transport: {} as never,
      paper: '2600.00006v1',
    })
    expect(host.history).toBe(readerHistory())
    await expect(host.fetch('https://elsewhere.example/x')).rejects.toThrow(TypeError)
  })
})

describe('the extension\'s host names its reader of a cited paper (link previews, phase 2: PDF-READER §20.8)', () => {
  it('paperAddress is arXiv\'s PDF page with the reader\'s hash (UI.md S-P-50b), any id form; its fetch reaches no new origin', async () => {
    const host = extensionHost({
      api: 'https://readarxiv.com',
      loopback: false,
      pdf: (ref) => `https://arxiv.org/pdf/${ref}`,
      prefs: { read: async () => null, write: async () => {}, watch: () => () => {} } as never,
      transport: {} as never,
      paper: '2600.00006v1',
    })
    expect(host.paperAddress?.('1607.06450')).toBe('https://arxiv.org/pdf/1607.06450#readarxiv')
    expect(host.paperAddress?.('hep-th/9901001')).toBe('https://arxiv.org/pdf/hep-th/9901001#readarxiv')
    await expect(host.fetch('https://api.semanticscholar.org/graph/v1/paper/x')).rejects.toThrow(TypeError)
  })
})

describe('the extension\'s host names our copy of the original by the digest a head states (PDF-READER §11.5)', () => {
  it('copy is our server\'s address of the bytes of that digest, the paper version\'s segment ours (`.` and `/` as `_`)', () => {
    const host = extensionHost({
      api: 'https://readarxiv.com',
      loopback: false,
      pdf: (ref) => `https://arxiv.org/pdf/${ref}`,
      prefs: { read: async () => null, write: async () => {}, watch: () => () => {} } as never,
      transport: {} as never,
      paper: '2600.00006v1',
    })
    const d = 'ab'.repeat(32)
    expect(host.copy?.('2600.00006v1', d)).toBe(`/api/v2/o/arxiv/2600_00006v1/${d}.pdf`)
    expect(host.copy?.('hep-th/9901001v2', d)).toBe(`/api/v2/o/arxiv/hep-th_9901001v2/${d}.pdf`)
  })
})
