// Time moved on in a reader's test whose timers are faked, and what the reader does meanwhile waited for.
import { vi } from 'vitest'

/** the clock moved on by `ms`, then turns of the event loop, and with them each import the reader has begun, however long the
 *  machine takes over it: a count of turns alone let a test read a reader whose code was not there yet (hosted CI, 2026-12-27).
 *  The imports are waited for between the turns, since what an import brings may begin another some turns on */
export async function pass(ms = 0) {
  await vi.advanceTimersByTimeAsync(ms)
  for (let i = 0; i < 10; i++) {
    for (let turn = 0; turn < 20; turn++) {
      await vi.advanceTimersByTimeAsync(0)
      await new Promise<void>((r) => setImmediate(r))
    }
    await vi.dynamicImportSettled()
  }
}
