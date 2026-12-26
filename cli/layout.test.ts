import assert from 'node:assert/strict'
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { dirname, isAbsolute, join, relative, resolve } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { NAMES } from '../adapters/claude-code/hooks/scenes.ts'
import { NODE, PROGRAMS } from './doctor.ts'

/**
 * A folder that moves takes its tests with it, and they go on passing. What
 * is left behind is what names it from outside: a manifest a program reads,
 * and a path the docs tell a person to type. These hold both to the files that
 * are here.
 */

const REPO = fileURLToPath(new URL('..', import.meta.url))
/** Folders that are not clint's own: what is installed, and what git keeps. */
const SKIPPED = new Set(['node_modules', '.git'])
/** The scene that CONTRIBUTING.md makes up to show how one is added. */
const EXAMPLE = 'harbor'

const json = (...path: string[]): Record<string, unknown> =>
  JSON.parse(readFileSync(join(REPO, ...path), 'utf8')) as Record<string, unknown>
const isFolder = (path: string): boolean => existsSync(path) && statSync(path).isDirectory()
/** A path written from the repository's root, as a manifest must write one. */
const isInside = (path: string): boolean => !isAbsolute(path) && !path.split('/').includes('..')

/** Every Markdown file of the repository, from its root. */
function docsIn(folder: string): string[] {
  return readdirSync(folder, { withFileTypes: true }).flatMap(entry => {
    const path = join(folder, entry.name)
    if (entry.isDirectory()) {
      return SKIPPED.has(entry.name) ? [] : docsIn(path)
    }

    return entry.name.endsWith('.md') ? [relative(REPO, path)] : []
  })
}

/** Whether a path from the root is there. A `*` stands for any run of letters in one name. */
function isThere(path: string): boolean {
  let folders = [REPO]
  for (const name of path.split('/').filter(Boolean)) {
    if (name.includes('*')) {
      const like = new RegExp(`^${name.split('*').map(part => part.replace(/[.+?^${}()|[\]\\]/g, '\\$&')).join('.*')}$`)
      folders = folders.flatMap(folder =>
        isFolder(folder) ? readdirSync(folder).filter(entry => like.test(entry)).map(entry => join(folder, entry)) : [],
      )
    } else {
      folders = folders.map(folder => join(folder, name)).filter(existsSync)
    }
  }

  return folders.length > 0
}

test('the Claude Code marketplace names a plugin that is there, whole', () => {
  const plugins = json('.claude-plugin', 'marketplace.json').plugins as { name: string; source: string }[]

  assert.deepEqual(plugins.map(({ name }) => name), ['clint'])
  for (const { name, source } of plugins) {
    assert.ok(isInside(source), source)
    const plugin = json(source, '.claude-plugin', 'plugin.json')
    assert.equal(plugin.name, name)
    // What the plugin's own manifest names is inside the plugin's folder.
    for (const key of ['icon', 'types']) {
      assert.ok(existsSync(join(REPO, source, String(plugin[key]))), `${key}: ${String(plugin[key])}`)
    }
    for (const module of json(source, 'hooks', 'hooks.json').modules as string[]) {
      assert.ok(existsSync(join(REPO, source, 'hooks', module)), module)
    }
  }
})

test('the Antigravity manifest names skills and a logo that are there', () => {
  const manifest = json('.antigravity-plugin', 'plugin.json')
  const skills = manifest.skills as string[]

  assert.equal(manifest.name, 'clint')
  assert.ok(isInside(String(manifest.logo)) && existsSync(join(REPO, String(manifest.logo))), String(manifest.logo))
  assert.equal(skills.length, 1)
  for (const folder of skills) {
    assert.ok(isInside(folder), folder)
    // One for /clint and one for each scene, as Grok's are.
    assert.deepEqual(readdirSync(join(REPO, folder)).sort(), ['clint', ...NAMES].sort())
    for (const name of readdirSync(join(REPO, folder))) {
      assert.ok(existsSync(join(REPO, folder, name, 'SKILL.md')), `${folder}/${name}/SKILL.md`)
    }
  }
})

test('every manifest and package gives the one version', () => {
  const versions = [
    ['.antigravity-plugin', 'plugin.json'],
    ['.grok-plugin', 'plugin.json'],
    ['adapters', 'claude-code', '.claude-plugin', 'plugin.json'],
    ['adapters', 'opencode', 'package.json'],
    ['cli', 'package.json'],
  ].map(path => [path.join('/'), json(...path).version])

  assert.match(String(versions[0]?.[1]), /^\d+\.\d+\.\d+$/)
  assert.deepEqual(
    versions.filter(([, version]) => version !== versions[0]?.[1]),
    [],
  )
})

test('the oldest versions the agents workflow runs are the ones the README says are enough', () => {
  const workflow = readFileSync(join(REPO, '.github', 'workflows', 'agents.yml'), 'utf8')
  const oldest = /if: \$\{\{ inputs\.versions == 'oldest' \}\}[^]*?<<'END'\n([^]*?)\n *END\n/.exec(workflow)?.[1] ?? ''
  const runs = (name: string) => new RegExp(`^ *${name}=(\\S+)$`, 'm').exec(oldest)?.[1]
  /** The version before "or later" in the "Needs" column of a program's row. */
  const needs = (row: string) =>
    new RegExp(`^\\| ${row}(\\d+\\.\\d+\\.\\d+) or later`, 'm').exec(readFileSync(join(REPO, 'README.md'), 'utf8'))?.[1]

  for (const [name, row] of [
    ['CLAUDE_CODE', 'Claude Code \\| '],
    ['OPENCODE_1', 'OpenCode \\| '],
    ['OPENCODE_2', 'OpenCode \\| .*; of version 2, '],
    ['AGY', 'Antigravity CLI \\| '],
    ['GROK', 'Cursor/Grok Build \\| '],
  ] as const) {
    assert.ok(needs(row), `the README gives no oldest version for ${name}`)
    assert.equal(runs(name), needs(row), name)
  }
})

test('the oldest versions clint doctor goes by are the ones the README says are enough', () => {
  const readme = readFileSync(join(REPO, 'README.md'), 'utf8')
  const table = /^\| Program \| Needs \| Checked on \|\n.*\n((?:\|.*\n)+)/m.exec(readme)?.[1] ?? ''
  const rows = table.trim().split('\n').map(row => row.split('|').map(cell => cell.trim()))

  assert.deepEqual(
    PROGRAMS.map(({ name, needs }) => [name, needs.map(({ version }) => version)]),
    rows.map(([, name, needs = '']) => [name, needs.match(/\d+\.\d+\.\d+/g)]),
  )
  assert.equal((json('cli', 'package.json').engines as { node: string }).node, `>=${NODE}`)
  assert.ok(readme.includes(`Node ${NODE} or later`))
})

test('every link in the docs leads to a file that is there', () => {
  const broken = docsIn(REPO).flatMap(doc =>
    [...readFileSync(join(REPO, doc), 'utf8').matchAll(/\]\(([^)\s]+)\)/g)]
      .map(([, target = '']) => target.split('#')[0] ?? '')
      .filter(target => target !== '' && !/^[a-z][a-z0-9+.-]*:/i.test(target))
      .filter(target => !existsSync(resolve(REPO, dirname(doc), target)))
      .map(target => `${doc}: ${target}`),
  )

  assert.deepEqual(broken, [])
})

test('every path of the repository that the docs name is there', () => {
  const tops = readdirSync(REPO).filter(name => !SKIPPED.has(name) && isFolder(join(REPO, name)))
  const adapters = readdirSync(join(REPO, 'adapters')).filter(name => isFolder(join(REPO, 'adapters', name)))
  const names = [...tops, ...adapters].map(name => name.replace(/\./g, '\\.')).join('|')
  // A folder of the repository with something under it, or anything named from `./`. Not what
  // follows a longer path, a package's scope or a home folder: `~/.config/opencode/` is not ours.
  const NAMED = new RegExp(`(?<![\\w@~$/.*-])(?:\\./[\\w.-]+|(?:${names})/)[\\w./*-]*`, 'g')
  // The same, in a copy that a program or the installer made: `.../clint/<path>`,
  // or in the folder that Grok names itself.
  const INSTALLED = new RegExp(`\\bclint(?:-[0-9a-f]{8})?/((?:${names})(?:/[\\w./*-]*)?)(?![\\w-])`, 'g')

  // A skill speaks to a model, of the file beside it: the adapters' own tests read those.
  const docs = docsIn(REPO).filter(doc => !doc.endsWith('SKILL.md'))
  const missing = docs.flatMap(doc => {
    const text = readFileSync(join(REPO, doc), 'utf8')
    const paths = [
      ...[...text.matchAll(NAMED)].map(([path]) => path),
      ...[...text.matchAll(INSTALLED)].map(([, path = '']) => path),
    ]

    return paths
      .map(path => path.replace(/^\.\//, '').replace(/[.]+$/, ''))
      .filter(path => !path.split('/').some(name => SKIPPED.has(name) || name === EXAMPLE))
      .filter(path => !isThere(path))
      .map(path => `${doc}: ${path}`)
  })

  assert.ok(docs.includes('README.md') && docs.includes(join('adapters', 'agy', 'README.md')))
  assert.deepEqual(missing, [])
})
