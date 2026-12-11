// A session started while the browser is offline (reader.ts openReader, `online: navigator.onLine`): its first state wants the
// paper's HTML version (machine.ts: the look stopped by the network, no layer), and the handler that asks it reads the session's
// state. The runtime acquires nothing until its maker holds it (session/runtime.ts `start`), so no handler reads the variable
// that holds the runtime before it is made: the session is not crashed, and shows the offline view the machine states (the
// network's, every ask failing at once while offline; the HTML version offered, a failed ask saying nothing of the paper).
// PDF.js never loads; every request of the host's network fails, as an offline browser's do.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULTS } from '../src/prefs.ts'
import type { Reader } from '../src/reader.ts'

vi.mock('../src/pdfjs/kit.ts', async (real) => ({
  ...(await real<object>()),
  loadKit: () => new Promise(() => {}),
}))
const { openReader } = await import('../src/reader.ts')

let reader: Reader | null = null
let errors: unknown[][] = []
beforeEach(() => {
  errors = []
  vi.spyOn(console, 'error').mockImplementation((...a: unknown[]) => void errors.push(a))
  vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false)
})
afterEach(() => {
  reader?.close()
  reader = null
  vi.restoreAllMocks()
})
/** turns passed: the asks the session made at its start answered (each refused at once) */
async function pass() {
  for (let i = 0; i < 50; i++) await new Promise<void>((r) => setImmediate(r))
}

describe('a session started while the browser is offline', () => {
  it('is not crashed at its start: it shows the network’s view, and offers the paper’s HTML version', async () => {
    const asked: string[] = []
    reader = openReader(document.createElement('div'), {
      host: {
        fetch: async (url: string) => {
          asked.push(String(url).split('?')[0] as string)
          throw new TypeError('Failed to fetch')
        },
        original: (ref) => `https://arxiv.org/pdf/${ref}`,
        prefs: {
          read: async () => ({ ...DEFAULTS, display: 'bilingual', target: 'de' }),
          write: async () => {},
          watch: () => () => {},
        },
      },
      paper: '2600.00001v1',
      visit: { display: 'bilingual', target: 'de' },
    })
    await pass()
    expect(errors.map((e) => e.map(String).join(' '))).toEqual([])
    const s = reader.state()
    expect(s.crashed).toBe(false)
    // (the look stopped by the network with no layer: told as the network's, asked again once the browser is online)
    expect(s.layer).toMatchObject({ s: 'refused', why: 'network' })
    // (arXiv's HTML version asked of the network, the ask failing: offered all the same)
    expect(asked).toContain('https://arxiv.org/html/2600.00001v1')
    expect(s.paper.html).toBe('https://arxiv.org/html/2600.00001v1#readarxiv')
  })
})
