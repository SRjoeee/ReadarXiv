import { mkdtempSync } from 'node:fs'
import { rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import type { TestProject } from 'vitest/node'

// The whole run's own temporary folder, every project's (vitest.config.ts, globalSetup): what a test, or a process it starts,
// leaves under os.tmpdir() is left in here and goes with it, in one place instead of a clean-up a test. It is made before the
// first worker is started (each takes its environment as it stands then) and removed when vitest closes, its tests ended.
// - Its name is short: a unix socket's path holds 104 bytes on macOS, whose own temporary folder takes 48 of them, and tsx, which
//   some tests start, opens one in it (`tsx-<user>/<pid>.pipe`).
// - It stands in the system's temporary folder: the disk, and the folders Docker shares, are those the tests always had.
// - A run killed on its way leaves the folder, `axt-t-` and six characters, with all that is in it; and beside it vitest's own
//   copies of the modules it transformed (folders of random names), whose place vitest chooses before any setup runs and which
//   it removes itself at a run's end.
export default function setup(project: TestProject): void {
  // once a run: the `extension` project inherits the root's setups, and would make a folder within the root's
  if (!project.isRootProject()) return
  const before = process.env.TMPDIR
  const own = mkdtempSync(join(tmpdir(), 'axt-t-'))
  process.env.TMPDIR = own
  // Async, so that a folder that cannot be removed is one error of vitest's closing and the rest of it goes on. A watch whose
  // configuration changes closes while its tests may still run, and vitest 4.1 does not wait for them here: this does, and goes on
  // where that run failed, whose error vitest says itself. A watch calls this again at each later restart, where it changes
  // nothing: the folder is gone, and the value is the one that stood before every setup
  project.vitest.onClose(async () => {
    await project.vitest.waitForTestRunEnd().catch(() => {})
    if (before === undefined) delete process.env.TMPDIR
    else process.env.TMPDIR = before
    await rm(own, { recursive: true, force: true, maxRetries: 3 })
  })
}
