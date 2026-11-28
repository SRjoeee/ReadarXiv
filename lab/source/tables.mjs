// lab/source/tables.mjs: writes packages/engine/src/source/tables.ts, the kernel's text symbols as LaTeX's own files in a TeX
// tree declare them (design 3c's second kind of list: it names the files it copies, and a check reads them in the tree a paper
// is compiled on). Read are the files the kernel reads: fonttext.ltx, the encodings it inputs (omlenc.def, omsenc.def,
// ot1enc.def, t1enc.def, ts1enc.def for the 8-bit engines; tuenc.def for the Unicode engines) and latex.ltx, whose defaults
// say what a name sets in an encoding that declares none (\DeclareTextSymbolDefault, \DeclareTextCommandDefault). A name is
// the kernel's text symbol where every declaration of it in these files is one (an encoding's \DeclareTextSymbol, a default
// that uses one: \DeclareTextSymbolDefault, TS1's \tc@check@symbol, whose fallback \tc@subst sets the same symbol in another
// family), whatever encoding the paper's text is in; its character the one tuenc.def states (\DeclareUnicodeSymbol, the TU
// encoding's slot being the code point). A name some declaration makes a command or an accent (OT1's \l, a bar over an l;
// the default \textvisiblespace, a drawn box; TS1's \texteuro, faked from a C where a family lacks it) is none.
// The files are copied out of each pinned compile image (lab/pdf/compile-images.json), never pulled, by the release check's
// `text-symbols` gate (lab/release-check/gates.mjs):
//   docker run --rm --pull never --network none -v <dir>:/out <image> sh -c "$(node lab/source/tables.mjs --copy)"
//   node lab/source/tables.mjs <dir>…           writes tables.ts from the trees (every directory must state the same table)
//   node lab/source/tables.mjs --check <dir>…   exit 0: tables.ts is every tree's; 1: a difference, each printed; 2: usage
import { execFileSync } from 'node:child_process'
import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const OUT = new URL('../../packages/engine/src/source/tables.ts', import.meta.url)
/** the shell line that copies the kernel's files out of an image into /out: fonttext.ltx, latex.ltx, and every encoding
 *  fonttext.ltx inputs, as it names them */
export const COPY =
  'f=$(kpsewhich fonttext.ltx) && cp "$f" "$(kpsewhich latex.ltx)" /out/ && for e in $(sed -n \'s/^\\\\input *{\\([a-z0-9]*enc\\.def\\)}.*/\\1/p\' "$f"); do cp "$(kpsewhich $e)" /out/ || exit 1; done'

/** a TeX source with its comments out (a `%` that is no `\%` to its line's end) */
const uncommented = (t) => t.replace(/(^|[^\\])%[^\n]*/g, '$1')
const NAME = String.raw`\\(?:[A-Za-z@]+|[^A-Za-z@\s])`
/** an argument at t[k] as TeX takes an undelimited one, past white space: a group's content, else one token; with its end */
function argAt(t, k) {
  while (/\s/.test(t[k] ?? '')) k++
  if (t[k] === '{') {
    let depth = 0
    for (let j = k; j < t.length; j++) {
      if (t[j] === '\\') j++
      else if (t[j] === '{') depth++
      else if (t[j] === '}' && --depth === 0) return { text: t.slice(k + 1, j).trim(), end: j + 1 }
    }
    return null
  }
  const m = new RegExp(`^(?:${NAME})`).exec(t.slice(k))
  return m ? { text: m[0], end: k + m[0].length } : t[k] ? { text: t[k], end: k + 1 } : null
}
/** the encoding files fonttext.ltx inputs, in its order */
export const encodingsOf = (fonttext) => [...uncommented(fonttext).matchAll(/\\input\s*\{\s*([a-z0-9]+enc\.def)\s*\}/g)].map((m) => m[1])

/**
 * Every declaration of a text command in the kernel's files (`files`: file name → text): `name`, its encoding (`TU` for
 * \UnicodeEncodingName, `?` a default), `kind` (symbol, command or accent) and, a TU symbol's, its character. Composites
 * (\DeclareTextComposite…, \DeclareUnicodeComposite) declare no name and are not read
 */
export function declarationsOf(files) {
  const out = []
  const latex = uncommented(files['latex.ltx'] ?? '')
  // (the kernel's TS1 check, `\CheckEncodingSubset\UseTextSymbol{TS1}<fallback>`, and the fallbacks that set their argument
  // in another family: a default through either uses the encoding's symbol)
  const sets = new Set([...latex.matchAll(/\\def\s*(\\[A-Za-z@]+)\s*#1\s*\{/g)].filter((m) => /\\selectfont\s*#1\s*\\egroup\s*$/.test(bodyAt(latex, m.index + m[0].length - 1))).map((m) => m[1]))
  const checks = new Map()
  for (const m of latex.matchAll(/\\def\s*(\\[A-Za-z@]+)\s*\{\s*\\CheckEncodingSubset\s*\\UseTextSymbol\s*\{(\w+)\}\s*(\\[A-Za-z@]+)\s*\}/g))
    if (sets.has(m[3])) checks.set(m[1], m[2])
  const symbolDefault = (body, name) => {
    const b = body.replace(/\s+/g, '')
    const via = /^(\\[A-Za-z@]+)(?:\{\d+\}|\d+)(\\.+)$/.exec(b)
    if (via && checks.has(via[1]) && via[2] === name) return checks.get(via[1])
    const direct = /^\\CheckEncodingSubset\\UseTextSymbol\{(\w+)\}(\\[A-Za-z@]+)(?:\{\d+\}|\d+)(\\.+)$/.exec(b)
    return direct && sets.has(direct[2]) && direct[3] === name ? direct[1] : null
  }
  const tuenc = uncommented(files['tuenc.def'] ?? '')
  // (tuenc.def's own definers, held to what they expand to: a symbol, a command, an accent of TU)
  const DEFINERS = {
    DeclareUnicodeSymbol: [/\\def\\DeclareUnicodeSymbol#1\{\\DeclareTextSymbol\{#1\}\{\\UnicodeEncodingName\}\}/, 'symbol'],
    DeclareUnicodeCommand: [/\\def\\DeclareUnicodeCommand#1\{\\DeclareTextCommand\{#1\}\{\\UnicodeEncodingName\}\}/, 'command'],
    DeclareUnicodeAccent: [/\\def\\DeclareUnicodeAccent#1#2\{/, 'accent'],
  }
  const tuDefiners = new Map(Object.entries(DEFINERS).filter(([, [re]]) => re.test(tuenc.replace(/\s+/g, ''))).map(([k, [, kind]]) => [k, kind]))
  const enc = (a) => (a.text === '\\UnicodeEncodingName' ? 'TU' : a.text)
  for (const [file, raw] of Object.entries(files)) {
    if (file === 'fonttext.ltx') continue
    const t = uncommented(raw)
    const re = /\\(DeclareText(?:Symbol|Command|Accent)(?:Default)?|ProvideText(?:Command)(?:Default)?|DeclareUnicode(?:Symbol|Command|Accent))(?![A-Za-z@])/g
    for (const m of t.matchAll(re)) {
      const cmd = m[1]
      const a = argAt(t, m.index + m[0].length)
      if (!a || !new RegExp(`^${NAME}$`).test(a.text)) continue
      const name = a.text
      if (cmd.startsWith('DeclareUnicode')) {
        if (file !== 'tuenc.def' || !tuDefiners.has(cmd)) continue
        const kind = tuDefiners.get(cmd)
        const v = argAt(t, a.end)
        const code = kind === 'symbol' && v && /^"([0-9A-Fa-f]{4,6})$/.exec(v.text)
        out.push({ file, name, enc: 'TU', kind, ...(code ? { char: String.fromCodePoint(Number.parseInt(code[1], 16)) } : {}) })
        continue
      }
      const kind = /Symbol/.test(cmd) ? 'symbol' : /Accent/.test(cmd) ? 'accent' : 'command'
      if (cmd.endsWith('Default')) {
        if (kind === 'command') {
          let k = a.end
          const o = /^\s*\[[^\]]*\]/.exec(t.slice(k))
          if (o) k += o[0].length
          const body = argAt(t, k)
          const via = body && symbolDefault(body.text, name)
          out.push({ file, name, enc: '?', kind: via ? 'symbol' : 'command', ...(via ? { uses: via } : {}) })
        } else {
          const e = argAt(t, a.end)
          out.push({ file, name, enc: '?', kind, ...(e ? { uses: e.text } : {}) })
        }
        continue
      }
      const e = argAt(t, a.end)
      if (!e) continue
      const v = kind === 'symbol' ? argAt(t, e.end) : null
      const code = enc(e) === 'TU' && v && /^"([0-9A-Fa-f]{4,6})$/.exec(v.text)
      out.push({ file, name, enc: enc(e), kind, ...(code ? { char: String.fromCodePoint(Number.parseInt(code[1], 16)) } : {}) })
    }
  }
  return out
}
/** a braced group's content whose `{` is at t[k] */
function bodyAt(t, k) {
  return argAt(t, k)?.text ?? ''
}

/** the kernel's text symbols (name → character) the files declare (declarationsOf): every declaration of the name a symbol, and
 *  tuenc.def's one character for it, a single code point */
export function kernelSymbolsOf(files) {
  const by = new Map()
  for (const d of declarationsOf(files)) by.set(d.name, [...(by.get(d.name) ?? []), d])
  const out = new Map()
  for (const [name, ds] of [...by].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) {
    if (!ds.every((d) => d.kind === 'symbol')) continue
    const chars = new Set(ds.filter((d) => d.enc === 'TU').map((d) => d.char))
    if (chars.size !== 1 || [...chars][0] === undefined || [...[...chars][0]].length !== 1) continue
    out.set(name, [...chars][0])
  }
  return out
}

/** what differs between the table (name → character) and the kernel's files in a tree (`files`): one sentence each */
export function differencesOf(table, files) {
  const found = kernelSymbolsOf(files)
  const out = []
  for (const [name, c] of Object.entries(table))
    if (!found.has(name)) out.push(`${name}: the table holds ${c}, the kernel declares it no text symbol of one character`)
    else if (found.get(name) !== c) out.push(`${name}: the table's ${c}, the kernel's ${found.get(name)}`)
  for (const [name, c] of found) if (!Object.hasOwn(table, name)) out.push(`${name}: the kernel's text symbol ${c}, the table does not hold it`)
  return out
}

/** the kernel's files in a directory copied out of a tree: fonttext.ltx, latex.ltx and the encodings fonttext.ltx inputs */
export function filesIn(dir) {
  const fonttext = readFileSync(join(dir, 'fonttext.ltx'), 'latin1')
  const names = ['fonttext.ltx', 'latex.ltx', ...encodingsOf(fonttext)]
  const have = new Set(readdirSync(dir))
  const missing = names.filter((n) => !have.has(n))
  if (missing.length) throw new Error(`${dir}: ${missing.join(', ')} missing`)
  return Object.fromEntries(names.map((n) => [n, readFileSync(join(dir, n), 'latin1')]))
}

/** tables.ts's text for a table, as the package's formatter writes it (Biome formats packages/**) */
export function tableSource(table) {
  const out = `// Generated by lab/source/tables.mjs from LaTeX's own files in the pinned compile images' trees (fonttext.ltx, latex.ltx,
// the encodings fonttext.ltx inputs). Do not edit: run the script again; the release check's \`text-symbols\` holds it to each
// image's tree.
/** the kernel's text symbols: each name every declaration of which in the kernel's encodings and defaults is a text symbol,
 *  with the one character tuenc.def states for it (lab/source/tables.mjs) */
export const KERNEL_TEXT_SYMBOLS: Readonly<Record<string, string>> = ${JSON.stringify(Object.fromEntries(table))}
`
  return execFileSync('pnpm', ['exec', 'biome', 'format', '--stdin-file-path=packages/engine/src/source/tables.ts'], {
    input: out,
    cwd: new URL('../..', import.meta.url).pathname,
    maxBuffer: 1 << 26,
  }).toString()
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  if (process.argv[2] === '--copy') {
    console.log(COPY)
    process.exit(0)
  }
  const check = process.argv.includes('--check')
  const dirs = process.argv.slice(2).filter((a) => a !== '--check')
  if (!dirs.length) {
    console.error('usage: node lab/source/tables.mjs [--check] <dir of the kernel files>…  (--copy: the shell line that copies them)')
    process.exit(2)
  }
  const tables = dirs.map((d) => kernelSymbolsOf(filesIn(d)))
  let bad = 0
  for (let i = 1; i < dirs.length; i++) {
    const found = differencesOf(Object.fromEntries(tables[0]), filesIn(dirs[i]))
    bad += found.length
    for (const f of found) console.log(`${dirs[i]} against ${dirs[0]}: ${f}`)
  }
  if (bad) process.exit(1)
  const text = tableSource(tables[0])
  if (check) {
    const { KERNEL_TEXT_SYMBOLS } = await import(OUT.href)
    for (const dir of dirs) {
      const found = differencesOf(KERNEL_TEXT_SYMBOLS, filesIn(dir))
      bad += found.length
      console.log(`${dir}: ${found.length ? `${found.length} differ` : `the ${Object.keys(KERNEL_TEXT_SYMBOLS).length} kernel text symbols are the tree's`}`)
      for (const f of found) console.log(`  ${f}`)
    }
    if (readFileSync(OUT, 'utf8') !== text) {
      console.log('tables.ts is not as the script writes it: run node lab/source/tables.mjs <dir>…')
      bad++
    }
    process.exit(bad ? 1 : 0)
  }
  writeFileSync(OUT, text)
  console.log(`tables.ts: ${tables[0].size} kernel text symbols, ${text.length} characters`)
}
