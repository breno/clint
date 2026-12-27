import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, symlinkSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { firstOf, keptPath, showingOf } from '../adapters/claude-code/hooks/lib/showing.ts'
import { NAMES } from '../adapters/claude-code/hooks/scenes.ts'
import { statePath } from './state.ts'

const REPO = fileURLToPath(new URL('..', import.meta.url))
const CLINT = join(REPO, 'cli', 'clint.ts')
/** A scene, whichever is the first. */
const SCENE = NAMES[0] as string

const scratch = mkdtempSync(join(tmpdir(), 'clint-cli-'))
after(() => rmSync(scratch, { recursive: true, force: true }))

/** Runs the command line with its own place to keep the scene, so no real one is touched. */
function run(clint: string, config: string, ...words: string[]) {
  return spawnSync(process.execPath, [clint, ...words], {
    encoding: 'utf8',
    env: { ...process.env, XDG_CONFIG_HOME: config, CLINT_WRAPPED: '' },
  })
}

function kept(config: string): unknown {
  return JSON.parse(readFileSync(join(config, 'clint', 'state.json'), 'utf8'))
}

test('scene keeps what it is told, and says it in one line', () => {
  const config = join(scratch, 'one')
  const set = run(CLINT, config, 'scene', 'chatsubo', 'heavy')

  assert.equal(set.status, 0)
  assert.equal(set.stdout, 'Scene: chatsubo. Fall: heavy.\n')
  assert.equal(set.stderr, '')
  assert.deepEqual(kept(config), { scene: 'chatsubo', fall: 'heavy' })

  // A word alone changes that much, and keeps the rest.
  assert.equal(run(CLINT, config, 'scene', 'light').stdout, 'Scene: chatsubo. Fall: light.\n')
  assert.equal(run(CLINT, config, 'scene', 'XMAS').stdout, 'Scene: xmas. Fall: light.\n')
  assert.equal(run(CLINT, config, 'scene', 'off').stdout, 'Scene: off.\n')
  assert.deepEqual(kept(config), { scene: 'off', fall: 'light' })
})

test('scene next goes to the scene after the one kept, round the end, and to the first from none', () => {
  const config = join(scratch, 'next')
  const said = NAMES.map(() => run(CLINT, config, 'scene', 'next').stdout)

  assert.deepEqual(said, NAMES.map(name => `Scene: ${name}. Fall: normal.\n`))
  assert.equal(run(CLINT, config, 'scene', 'next').stdout, `Scene: ${SCENE}. Fall: normal.\n`)
  assert.equal(run(CLINT, config, 'scene', 'off').status, 0)
  assert.equal(run(CLINT, config, 'scene', 'next', 'heavy').stdout, `Scene: ${SCENE}. Fall: heavy.\n`)
  assert.deepEqual(kept(config), { scene: SCENE, fall: 'heavy' })
})

test('the plugins that start with the kept scene look for it where the command keeps it, and read what it wrote', () => {
  const { XDG_CONFIG_HOME } = process.env
  assert.equal(keptPath({ XDG_CONFIG_HOME, HOME: homedir() }), statePath())
  assert.equal(keptPath({ HOME: homedir() }), join(homedir(), '.config', 'clint', 'state.json'))

  const config = join(scratch, 'for the plugins')
  assert.equal(run(CLINT, config, 'scene', 'swamp', 'light').status, 0)
  assert.equal(run(CLINT, config, 'idle', '5').status, 0)
  const path = keptPath({ XDG_CONFIG_HOME: config, HOME: homedir() }) ?? ''
  assert.deepEqual(firstOf(readFileSync(path, 'utf8')), { scene: 'swamp', fall: 'light' })
  // No scene is nothing to start with.
  assert.equal(run(CLINT, config, 'scene', 'off').status, 0)
  assert.equal(firstOf(readFileSync(path, 'utf8')), undefined)
})

test('scene with no words says what is showing and how to change it, and changes nothing', () => {
  const config = join(scratch, 'two')
  const fresh = run(CLINT, config, 'scene')

  assert.equal(fresh.status, 0)
  assert.match(fresh.stdout, /^Scene: off\.\nUsage: clint scene \[/)
  assert.equal(existsSync(join(config, 'clint', 'state.json')), false)

  run(CLINT, config, 'scene', 'winter')
  assert.match(run(CLINT, config, 'scene').stdout, /^Scene: winter\./)
})

test('idle keeps its minutes beside the scene, says them, and is off to begin with', () => {
  const config = join(scratch, 'idle')
  assert.equal(run(CLINT, config, 'idle').stdout, 'Idle: off.\nUsage: clint idle [<minutes>|off]\n')
  assert.equal(existsSync(join(config, 'clint', 'state.json')), false)

  assert.equal(run(CLINT, config, 'idle', '5').stdout, 'Idle: 5 minutes.\n')
  assert.equal(run(CLINT, config, 'scene', 'winter', 'heavy').status, 0)
  assert.deepEqual(kept(config), { scene: 'winter', fall: 'heavy', idle: 5 })
  run(CLINT, config, 'words', 'off')
  assert.deepEqual(kept(config), { scene: 'winter', fall: 'heavy', words: 'off', idle: 5 })
  run(CLINT, config, 'words', 'on')
  assert.match(run(CLINT, config, 'idle').stdout, /^Idle: 5 minutes\.\n/)
  assert.equal(run(CLINT, config, 'idle', '1').stdout, 'Idle: 1 minute.\n')

  for (const words of [['0'], ['-1'], ['1.5'], ['1441'], ['soon'], ['5', '6']]) {
    const wrong = run(CLINT, config, 'idle', ...words)
    assert.equal(wrong.status, 2, words.join(' '))
    assert.match(wrong.stderr, /^Usage: clint idle \[/)
  }
  assert.equal(run(CLINT, config, 'idle', 'off').stdout, 'Idle: off.\n')
  assert.deepEqual(kept(config), { scene: 'winter', fall: 'heavy', words: 'on' })
})

test('words that name nothing are refused with the usage, and the scene stays', () => {
  const config = join(scratch, 'three')
  run(CLINT, config, 'scene', 'winter', 'heavy')
  const wrong = run(CLINT, config, 'scene', 'tokyo')

  assert.equal(wrong.status, 2)
  assert.equal(wrong.stdout, '')
  assert.match(wrong.stderr, /^Usage: clint scene \[/)
  assert.deepEqual(kept(config), { scene: 'winter', fall: 'heavy' })
})

test('words turns the scene\'s words off by themselves, and nothing else done to the scene turns them on', () => {
  const config = join(scratch, 'words')
  const usage = 'Usage: clint words [on|off]\n'

  assert.equal(run(CLINT, config, 'words').stdout, `Words: on.\n${usage}`)
  assert.equal(existsSync(join(config, 'clint', 'state.json')), false)
  run(CLINT, config, 'scene', SCENE, 'heavy')
  // What is kept is what an older clint kept: with no word of the setting, it is on.
  assert.deepEqual(kept(config), { scene: SCENE, fall: 'heavy' })
  assert.equal(run(CLINT, config, 'words').stdout, `Words: on.\n${usage}`)
  assert.doesNotMatch(run(CLINT, config, 'scene').stdout, /Words/)

  const off = run(CLINT, config, 'words', 'OFF')
  assert.deepEqual([off.status, off.stdout, off.stderr], [0, 'Words: off. The program keeps its own.\n', ''])
  assert.deepEqual(kept(config), { scene: SCENE, fall: 'heavy', words: 'off' })
  assert.match(run(CLINT, config, 'scene').stdout, /^Scene: \S+ Fall: heavy\.\nWords: off\..*\nUsage: clint scene \[/)
  for (const word of ['off', 'light', ...NAMES, 'auto']) {
    run(CLINT, config, 'scene', word)
  }
  assert.deepEqual(kept(config), { scene: 'auto', fall: 'light', words: 'off' })

  const wrong = run(CLINT, config, 'words', 'maybe')
  assert.deepEqual([wrong.status, wrong.stdout, wrong.stderr], [2, '', usage])
  assert.equal(run(CLINT, config, 'words', 'on').stdout, 'Words: on.\n')
  assert.deepEqual(kept(config), { scene: 'auto', fall: 'light', words: 'on' })
})

test('a setting of the words that does not read as one is on, and the scene kept with it stays', () => {
  for (const words of [undefined, null, false, 'OFF', { off: true }]) {
    assert.deepEqual(showingOf({ scene: SCENE, fall: 'heavy', words }), { scene: SCENE, fall: 'heavy' })
  }
  // And the other way round: a scene that is gone does not take the setting with it.
  assert.deepEqual(showingOf({ scene: 'tokyo', words: 'off' }), { scene: 'off', fall: 'normal', words: 'off' })
})

test('help, and a command there is none of', () => {
  const config = join(scratch, 'four')
  const help = run(CLINT, config, 'help')

  assert.equal(help.status, 0)
  assert.match(help.stdout, /clint scene/)
  assert.match(help.stdout, /clint words/)
  assert.match(help.stdout, /clint wrap/)
  assert.equal(run(CLINT, config).stdout, help.stdout)
  assert.match(run(CLINT, config, '--version').stdout, /^clint \d+\.\d+\.\d+\n$/)

  const wrong = run(CLINT, config, 'dance')
  assert.equal(wrong.status, 2)
  assert.match(wrong.stderr, /no such command: dance/)
  assert.equal(run(CLINT, config, 'wrap').status, 2)
})

test('wrap with no terminal to paint on just runs the command, and exits as it did', () => {
  const config = join(scratch, 'five')
  const ran = run(CLINT, config, 'wrap', 'sh', '-c', 'echo out; echo err >&2; exit 7')

  assert.equal(ran.status, 7)
  assert.equal(ran.stdout, 'out\n')
  assert.equal(ran.stderr, 'err\n')

  const missing = run(CLINT, config, 'wrap', 'no-such-command-anywhere')
  assert.equal(missing.status, 127)
  assert.match(missing.stderr, /command not found: no-such-command-anywhere/)
})

test('the launcher runs the command line from wherever it is linked', () => {
  const config = join(scratch, 'six')
  const link = join(scratch, 'clint')
  symlinkSync(join(REPO, 'cli', 'bin', 'clint'), link)
  const set = spawnSync(link, ['scene', 'xmas', 'normal'], {
    encoding: 'utf8',
    // The launcher keeps Node's compile cache: not in the home of whoever runs this.
    env: { ...process.env, XDG_CONFIG_HOME: config, XDG_CACHE_HOME: join(scratch, 'cache') },
  })

  assert.equal(set.status, 0)
  assert.equal(set.stdout, 'Scene: xmas. Fall: normal.\n')
})

/**
 * A clone of the repo as a plugin installer leaves it: the sources, and
 * nothing installed. `node_modules` is looked for in each folder on the way
 * up, so the copy sits where none of those holds the wrapper's libraries.
 */
function bareClone(): string {
  const clone = join(scratch, 'clone')
  const isSource = (path: string) => !path.includes('node_modules')
  cpSync(join(REPO, 'cli'), join(clone, 'cli'), { recursive: true, filter: isSource })
  cpSync(join(REPO, 'adapters', 'claude-code', 'hooks'), join(clone, 'adapters', 'claude-code', 'hooks'), {
    recursive: true,
    filter: isSource,
  })
  cpSync(join(REPO, 'adapters', 'opencode', 'paint.ts'), join(clone, 'adapters', 'opencode', 'paint.ts'))

  return clone
}

test('scene and help run from a bare clone, with nothing installed', () => {
  const clone = bareClone()
  const clint = join(clone, 'cli', 'clint.ts')
  const config = join(scratch, 'seven')
  assert.equal(existsSync(join(clone, 'cli', 'node_modules')), false)

  const set = run(clint, config, 'scene', 'chatsubo', 'heavy')
  assert.equal(set.stderr, '')
  assert.equal(set.status, 0)
  assert.equal(set.stdout, 'Scene: chatsubo. Fall: heavy.\n')
  assert.deepEqual(kept(config), { scene: 'chatsubo', fall: 'heavy' })

  assert.match(run(clint, config, 'scene').stdout, /^Scene: chatsubo\. Fall: heavy\.\n/)
  assert.equal(run(clint, config, 'scene', 'tokyo').status, 2)
  assert.equal(run(clint, config, 'help').status, 0)

  // Without a terminal, wrap needs nothing installed either.
  assert.equal(run(clint, config, 'wrap', 'sh', '-c', 'exit 3').status, 3)
})

test('nothing the command line loads at the start is one of the wrapper’s libraries', () => {
  // What `scene` reaches: the command line, where the scene is kept, and the scenes themselves.
  for (const file of ['clint.ts', 'state.ts', 'wrap.ts']) {
    const source = readFileSync(join(REPO, 'cli', file), 'utf8')
    const imports = [...source.matchAll(/^import\s[^'"]*['"]([^'"]+)['"]/gm)].map(match => match[1] ?? '')

    for (const name of imports) {
      assert.ok(name.startsWith('.') || name.startsWith('node:'), `${file} imports ${name}`)
      assert.ok(!/session|shadow|stage/.test(name), `${file} imports ${name} at the start`)
    }
  }
})
