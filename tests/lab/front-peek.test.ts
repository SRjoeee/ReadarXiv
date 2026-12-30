// @vitest-environment node
import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, relative } from 'node:path'
import { expect, it } from 'vitest'

// lab/pdf/spikes/front-peek.mjs runs: no gate does, and it had gone on naming an export of the front end's that was removed
const SPIKES = join(__dirname, '../../lab/pdf/spikes')
it("front-peek prints a paper's counts and the words of its units", () => {
  const dir = mkdtempSync(join(tmpdir(), 'axt-peek-'))
  try {
    mkdirSync(join(dir, 'src'))
    writeFileSync(join(dir, 'src/main.tex'), '\\documentclass{article}\n\\begin{document}\n\\section{Our own heading}\nOur own words with $x$ in them.\n\\end{document}\n')
    const said = execFileSync('node', ['--import', 'tsx', join(SPIKES, 'front-peek.mjs'), relative(join(SPIKES, '../data/corpus'), dir)], { encoding: 'utf8' })
    expect(said).toContain('[heading] Our own heading')
    expect(said).toContain('[para] Our own words with in them.')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
