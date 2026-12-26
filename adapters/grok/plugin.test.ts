import assert from 'node:assert/strict'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { isAbsolute, join, resolve } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { NAMES } from '../claude-code/hooks/scenes.ts'

/**
 * What Grok reads to install the plugin: the manifest at the repository's
 * root, and the skills it names. `grok plugin validate .` says whether Grok
 * takes them; these say that they still point at what is here.
 */

const ROOT = fileURLToPath(new URL('../..', import.meta.url))
const MANIFEST = join(ROOT, '.grok-plugin', 'plugin.json')

/** A skill's front matter, as its keys and what follows each. */
function frontMatterOf(skill: string): Record<string, string> {
  const [, front = ''] = /^---\n([\s\S]*?)\n---\n/.exec(skill) ?? []
  const keys: Record<string, string> = {}
  let last = ''
  for (const line of front.split('\n')) {
    const [, key, value] = /^([a-z-]+): ?(.*)$/.exec(line) ?? []
    if (key !== undefined) {
      last = key
      keys[key] = value ?? ''
    } else if (last !== '') {
      // A folded value goes on over the lines under its key.
      keys[last] = `${keys[last]} ${line.trim()}`
    }
  }

  return keys
}

const manifest = JSON.parse(readFileSync(MANIFEST, 'utf8')) as Record<string, unknown>
const skills = resolve(ROOT, String(manifest.skills))

test('the manifest names the plugin, and its skills by a path inside the repository', () => {
  assert.equal(manifest.name, 'clint')
  assert.match(String(manifest.version), /^\d+\.\d+\.\d+$/)
  assert.ok(String(manifest.description).length > 0)
  assert.equal(typeof manifest.skills, 'string')
  assert.ok(!isAbsolute(String(manifest.skills)) && !String(manifest.skills).includes('..'))
  assert.equal(skills, join(ROOT, 'adapters', 'grok', 'skills'))
  // The logo is a file of the repository, named from its root.
  assert.ok(!isAbsolute(String(manifest.logo)) && existsSync(join(ROOT, String(manifest.logo))))
})

test('the plugin is the whole repository: all that the status line needs is under the manifest\'s folder', () => {
  for (const needed of ['adapters/grok/statusline.ts', 'adapters/grok/row.ts', 'adapters/agy/strip.ts', 'adapters/agy/switch.ts', 'cli/clint.ts']) {
    assert.ok(existsSync(join(ROOT, needed)), needed)
  }
})

test('the docs name the folder Grok installs clint in, whole', () => {
  for (const doc of ['README.md', 'adapters/grok/README.md']) {
    const paths = readFileSync(join(ROOT, doc), 'utf8').match(/installed-plugins\/[^/`\s]+\//g) ?? []

    assert.ok(paths.length > 0, doc)
    // Grok 2.0.25 makes this name from https://github.com/breno/clint. A pattern such as `clint-*`
    // matches somebody else's plugin too, and the shell would run whichever sorts first.
    assert.deepEqual([...new Set(paths)], ['installed-plugins/clint-d9b738cf/'], doc)
  }
})

test('there is a skill for /clint and for each scene, under its own name', () => {
  assert.deepEqual(readdirSync(skills).sort(), ['clint', ...NAMES].sort())
  for (const name of readdirSync(skills)) {
    const keys = frontMatterOf(readFileSync(join(skills, name, 'SKILL.md'), 'utf8'))

    assert.equal(keys.name, name)
    assert.match(keys.description ?? '', new RegExp(`Use only when the user types /${name}\\.$`), name)
    // A scene is switched when the person says so, never when the model thinks of it.
    assert.equal(keys['disable-model-invocation'], 'true', name)
  }
})

test('each skill has the model run the one command, with the words it is to pass', () => {
  for (const name of readdirSync(skills)) {
    const folder = join(skills, name)
    const skill = readFileSync(join(folder, 'SKILL.md'), 'utf8')
    const [, link = ''] = /\[switch\.ts\]\(([^)]+)\)/.exec(skill) ?? []
    const [, command = ''] = /```\n(.*)\n```/.exec(skill) ?? []

    assert.equal(resolve(folder, link), join(ROOT, 'adapters', 'agy', 'switch.ts'), name)
    assert.ok(existsSync(resolve(folder, link)), name)
    const words = name === 'clint' ? '<words from the list>' : `toggle ${name}`

    assert.equal(command, `node <full path to agy/switch.ts> ${words}`, name)
    // What was typed is shown to the model as words to choose from, and never inside a command.
    for (const [fenced] of skill.matchAll(/```[\s\S]*?```/g)) {
      assert.ok(!fenced.includes('$'), `${name}: ${fenced}`)
    }
  }
})
