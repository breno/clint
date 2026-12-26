import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { basename, join, relative } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

/**
 * clint is decoration, and the wrapper sits between a person's keys and the
 * program they type into. So nothing it ships may reach the network. This
 * reads every source file and holds it to three things: the modules it names
 * are on a short list, it names none of the calls and tools that open a
 * connection, and it starts a program only if it is one of the files known to.
 *
 * It reads source as text, so it guards against a careless change, not a
 * careful attempt to hide one: that is what reading a change is for.
 *
 * The installer is the one file that fetches, and it is no part of what runs
 * afterwards: it clones this repository and has npm fetch the pinned
 * packages. `install.test.ts` holds it to this repository.
 */

const REPO = fileURLToPath(new URL('..', import.meta.url))
const SOURCE = /\.(?:[cm]?[jt]sx?|sh)$/
const TEST = /\.test\.[cm]?[jt]sx?$/
const INSTALLER = 'install.sh'

/** Everything a source file may load that is not a file of clint's own. None of them opens a connection. */
const MODULES = new Set([
  'node:child_process',
  'node:fs',
  'node:os',
  'node:path',
  'node:tty',
  'node:url',
  'node:util',
  // What `clint wrap` draws with.
  '@lydell/node-pty',
  '@xterm/headless',
  '@xterm/addon-unicode11',
  // What each program hands its plugin.
  'claude-code',
  '@opencode-ai/plugin/tui',
  '@opencode/plugin/tui',
  '@opentui/core',
])

/**
 * Node's compile cache is turned on through `node:module`, which could also
 * load any other module. So one file may name it, and only for that.
 */
const CACHE_MODULE = 'node:module'
const CACHE_FILE = 'cli/cache.mjs'

/** A file of clint's own: beside the one that names it, or, in the launcher, under the folder it found itself in. */
const OWN = /^(?:\.\.?|\$cli)\//

/** What starts a program. */
const STARTING = new Set(['node:child_process', '@lydell/node-pty'])
/**
 * The files that start one, and what: each was read for it. A new file that
 * starts a program fails here until it is read and added.
 */
const STARTERS = new Set([
  // The program a person wraps, and `stty`.
  'cli/session.ts',
  'cli/wrap.ts',
  // Each agent that is on the PATH, asked for its version and nothing else.
  'cli/doctor.ts',
  // `node cli/clint.ts scene ...`.
  'adapters/agy/switch.ts',
  // The status line command a person had before, which they asked to keep.
  'adapters/agy/statusline.ts',
  'adapters/grok/statusline.ts',
  // Not shipped to run: these put a program on an emulated terminal to check clint against it.
  'cli/dev/check.ts',
  // OpenCode, asked for its version, and to stop the server that version 2 leaves.
  'cli/dev/plugged.ts',
  'cli/dev/screen.ts',
  // Not shipped to run either: `ps`, and `clint` around a `sh` that sits still, to measure what a scene costs.
  'cli/dev/cost.ts',
])

/** Other ways to a module, calls that open a connection, and tools that do. None may be named at all. */
const WAYS_OUT =
  /\b(?:getBuiltinModule|createRequire|process\.binding|fetch|WebSocket|XMLHttpRequest|EventSource|sendBeacon|curl|wget|nc|ncat|netcat|telnet|ssh|scp|sftp|ftp)\b/g

const QUOTED = /^(['"])([^'"`\n]+)\1$/

/** Folders that are not clint's own code: what is installed, and the types Claude Code writes beside the plugin. */
function isSkipped(folder: string, name: string): boolean {
  return (
    name === 'node_modules' || name === '.git' || name === '.github' || (name === 'types' && basename(folder) === '.claude-plugin')
  )
}

function sourcesIn(folder: string): string[] {
  return readdirSync(folder, { withFileTypes: true }).flatMap(entry => {
    const path = join(folder, entry.name)
    if (entry.isDirectory()) {
      return isSkipped(folder, entry.name) ? [] : sourcesIn(path)
    }

    return SOURCE.test(entry.name) && !TEST.test(entry.name) ? [path] : []
  })
}

/** Every module a source names, however it names it; `undefined` for one this cannot read. */
export function modulesIn(source: string): (string | undefined)[] {
  const named: (string | undefined)[] = []
  // import ... from '...', and export ... from '...', over as many lines as it takes.
  for (const [, , name] of source.matchAll(/\b(?:import|export)\b[^;'"`]*?\bfrom\s*(['"`])([^'"`\n]*)\1/g)) {
    named.push(name)
  }
  // import '...'
  for (const [, , name] of source.matchAll(/\bimport\s*(['"`])([^'"`\n]*)\1/g)) {
    named.push(name)
  }
  // import(...) and require(...): only a plain quoted name can be read.
  for (const [, inside] of source.matchAll(/\b(?:import|require)\s*\(([^)]*)\)/g)) {
    named.push(QUOTED.exec((inside ?? '').trim())?.[2])
  }

  return named
}

/** What is wrong with one source file, a line for each thing. */
export function faultsOf(path: string, source: string): string[] {
  const faults: string[] = []
  for (const name of modulesIn(source)) {
    if (name === undefined) {
      faults.push(`${path}: loads a module by a name that is not a plain quoted one`)
    } else if (name === CACHE_MODULE && path === CACHE_FILE) {
      if (!/^import \{ enableCompileCache, flushCompileCache \} from 'node:module'$/m.test(source)) {
        faults.push(`${path}: takes more from ${name} than the compile cache`)
      }
    } else if (!OWN.test(name) && !MODULES.has(name)) {
      faults.push(`${path}: loads ${name}, which is not on the list`)
    } else if (STARTING.has(name) && !STARTERS.has(path)) {
      faults.push(`${path}: starts a program (${name}) and is not on the list of files that do`)
    }
  }
  for (const [word] of source.matchAll(WAYS_OUT)) {
    faults.push(`${path}: names ${word}`)
  }

  return faults
}

test('nothing clint ships can reach the network', () => {
  const sources = [...sourcesIn(REPO), join(REPO, 'cli', 'bin', 'clint')]
    .map(path => relative(REPO, path).split('\\').join('/'))
    .filter(path => path !== INSTALLER)
  assert.ok(sources.length > 20, `only ${sources.length} source files were found`)

  assert.deepEqual(
    sources.flatMap(path => faultsOf(path, readFileSync(join(REPO, path), 'utf8'))),
    [],
  )
  for (const path of STARTERS) {
    assert.ok(sources.includes(path), `${path} is on the list of files that start a program, and is not there`)
  }
})

test('the ways out it knows are each found', () => {
  const caught = (path: string, source: string) => faultsOf(path, source).length > 0
  for (const source of [
    `import http from 'node:http'`,
    `import 'node:net'`,
    `import { connect } from "net"`,
    `import {\n  request,\n} from 'node:https'`,
    `export * from 'node:dgram'`,
    `import x from 'undici'`,
    `const net = require('net')`,
    'const net = await import(`node:net`)',
    `const net = await import(name)`,
    `const net = process.getBuiltinModule('net')`,
    `fetch('https://example.com')`,
    `const get = globalThis.fetch`,
    `new WebSocket(url)`,
    `spawnSync('curl', [url])`,
    `exec wget "$1"`,
  ]) {
    assert.ok(caught('cli/stage.ts', source), source)
  }
  // Only the cache's own file may name what turns the cache on, and nothing else from there.
  assert.ok(caught('cli/stage.ts', `import { enableCompileCache } from 'node:module'`))
  assert.ok(caught('cli/cache.mjs', `import Module from 'node:module'`))
  assert.ok(!caught('cli/cache.mjs', `import { enableCompileCache, flushCompileCache } from 'node:module'`))
  // A file that is not known to start programs may not, whatever the program.
  assert.ok(caught('cli/stage.ts', `import { spawnSync } from 'node:child_process'`))
  assert.ok(!caught('cli/session.ts', `import { spawnSync } from 'node:child_process'`))
  // What clint's own files do.
  assert.ok(!caught('cli/stage.ts', `import { a } from './a.ts'\nimport type { B } from '../b'\nconst { c } = await import('./c.ts')`))
})
