import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { join, relative } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

/**
 * clint is decoration, and the wrapper sits between a person's keys and the
 * program they type into. So nothing it ships may reach the network: this
 * reads every source file and fails on anything that could.
 *
 * The installer is the one file that fetches, and it is no part of what runs
 * afterwards: it clones this repository and has npm fetch the pinned
 * packages. `install.test.ts` holds it to this repository.
 */

const REPO = fileURLToPath(new URL('..', import.meta.url))
/** Folders that are not clint's own code: what is installed, and what a host writes. */
const SKIPPED = new Set(['node_modules', '.git', '.github', 'types'])
const SOURCE = /\.(ts|tsx|js|mjs|cjs|sh)$/
const INSTALLER = join(REPO, 'install.sh')
const TEST = /\.test\.(ts|tsx)$/

/** Ways out to the network: Node's modules for it, and what a script can call without one. */
const WAYS_OUT = [
  /from\s+['"](?:node:)?(?:http|https|http2|net|tls|dgram|dns)(?:\/promises)?['"]/,
  /(?:import|require)\(\s*['"](?:node:)?(?:http|https|http2|net|tls|dgram|dns)(?:\/promises)?['"]/,
  /\bfetch\s*\(/,
  /\b(?:WebSocket|XMLHttpRequest|EventSource|sendBeacon)\b/,
  /\b(?:curl|wget|nc)\s/,
]

function sourcesIn(folder: string): string[] {
  return readdirSync(folder, { withFileTypes: true }).flatMap(entry => {
    const path = join(folder, entry.name)
    if (entry.isDirectory()) {
      return SKIPPED.has(entry.name) ? [] : sourcesIn(path)
    }

    return SOURCE.test(entry.name) && !TEST.test(entry.name) && path !== INSTALLER ? [path] : []
  })
}

test('nothing clint ships can reach the network', () => {
  const sources = [...sourcesIn(REPO), join(REPO, 'cli', 'bin', 'clint')]
  assert.ok(sources.length > 20, `only ${sources.length} source files were found`)

  const found = sources.flatMap(path =>
    readFileSync(path, 'utf8')
      .split('\n')
      .flatMap((line, at) =>
        WAYS_OUT.some(way => way.test(line)) ? [`${relative(REPO, path)}:${at + 1}: ${line.trim()}`] : [],
      ),
  )
  assert.deepEqual(found, [])
})
