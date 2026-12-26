import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { chmodSync, mkdirSync, mkdtempSync, readdirSync, rmSync, statSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

const CLINT = fileURLToPath(new URL('bin/clint', import.meta.url))
const CACHE = fileURLToPath(new URL('cache.mjs', import.meta.url))

/** A home with nothing in it, and where its cache would go. */
function scratch(): { home: string; cache: string; env: NodeJS.ProcessEnv } {
  const home = mkdtempSync(join(tmpdir(), 'clint-cache-'))
  const env = { ...process.env, HOME: home, XDG_CONFIG_HOME: join(home, 'config'), XDG_CACHE_HOME: join(home, 'cache') }

  return { home, cache: join(home, 'cache', 'clint'), env }
}

/** Every file under a folder. */
function filesIn(folder: string): string[] {
  return readdirSync(folder, { recursive: true, withFileTypes: true })
    .filter(entry => entry.isFile())
    .map(entry => entry.name)
}

test('the launcher keeps a cache that is the person’s alone, and starts from it', t => {
  const { home, cache, env } = scratch()
  t.after(() => rmSync(home, { recursive: true, force: true }))

  const first = spawnSync(CLINT, ['version'], { env, encoding: 'utf8' })
  assert.equal(first.status, 0, first.stderr)
  assert.equal(statSync(cache).mode & 0o777, 0o700)
  // Told to whoever reads the run: an older Node may keep less than a newer one.
  t.diagnostic(`${filesIn(cache).length} files kept by Node ${process.version}`)

  const second = spawnSync(CLINT, ['version'], { env, encoding: 'utf8' })
  assert.equal(second.status, 0, second.stderr)
  assert.equal(second.stdout, first.stdout)
})

test('a folder that someone else could write to is not used', t => {
  const { home, cache, env } = scratch()
  t.after(() => rmSync(home, { recursive: true, force: true }))
  mkdirSync(cache, { recursive: true })
  chmodSync(cache, 0o777)

  const ran = spawnSync(CLINT, ['version'], { env, encoding: 'utf8' })
  assert.equal(ran.status, 0, ran.stderr)
  assert.deepEqual(filesIn(cache), [])
})

test('clint starts where no cache can be kept', t => {
  const { home, env } = scratch()
  t.after(() => rmSync(home, { recursive: true, force: true }))

  // A file where the folder would be.
  const ran = spawnSync(CLINT, ['version'], { env: { ...env, XDG_CACHE_HOME: CACHE }, encoding: 'utf8' })
  assert.equal(ran.status, 0, ran.stderr)
  assert.match(ran.stdout, /\d+\.\d+\.\d+/)
})

test('the cache is not handed on to a program clint starts', t => {
  const { home, env } = scratch()
  t.after(() => rmSync(home, { recursive: true, force: true }))

  const ran = spawnSync(process.execPath, ['--import', CACHE, '-p', 'String(process.env.NODE_COMPILE_CACHE)'], {
    env: { ...env, NODE_COMPILE_CACHE: undefined },
    encoding: 'utf8',
  })
  assert.equal(ran.stdout.trim(), 'undefined', ran.stderr)
})
