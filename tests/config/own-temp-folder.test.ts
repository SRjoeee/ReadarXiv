// @vitest-environment node
import { execFileSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import { basename, dirname } from 'node:path'
import { expect, it } from 'vitest'

it("the temporary folder a test has is the run's own, made once (tests/own-temp-folder.ts), and a process it starts has the same", () => {
  expect(basename(tmpdir())).toMatch(/^axt-t-/)
  expect(basename(dirname(tmpdir()))).not.toMatch(/^axt-t-/)
  expect(execFileSync(process.execPath, ['-p', 'os.tmpdir()'], { encoding: 'utf8' }).trim()).toBe(tmpdir())
})
