import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { NOTHING } from '../claude-code/hooks/lib/showing.ts'
import { readState, writeState } from '../../cli/state.ts'
import { wordsOf } from './switch.ts'

const COMMAND = fileURLToPath(new URL('./switch.ts', import.meta.url))
/** The command line `switch.ts` hands its words to. Where it is not there yet, only the words are tested. */
const CLINT = fileURLToPath(new URL('../../cli/clint.ts', import.meta.url))

const config = mkdtempSync(join(tmpdir(), 'clint-agy-'))
process.env.XDG_CONFIG_HOME = config
after(() => rmSync(config, { recursive: true, force: true }))

function run(...typed: string[]) {
  return spawnSync(process.execPath, [COMMAND, ...typed], { encoding: 'utf8' })
}

test('what is typed after /clint goes to `clint scene`, with or without the word scene', () => {
  assert.deepEqual(wordsOf('scene chatsubo heavy', NOTHING), ['chatsubo', 'heavy'])
  assert.deepEqual(wordsOf('chatsubo heavy', NOTHING), ['chatsubo', 'heavy'])
  assert.deepEqual(wordsOf('scene off', NOTHING), ['off'])
  assert.deepEqual(wordsOf('  Scene   XMAS ', NOTHING), ['xmas'])
  assert.deepEqual(wordsOf('/clint scene winter light', NOTHING), ['winter', 'light'])
})

test('no words ask what is showing, and words that name nothing are left for `clint` to refuse', () => {
  assert.deepEqual(wordsOf('', NOTHING), [])
  assert.deepEqual(wordsOf('scene', NOTHING), [])
  assert.deepEqual(wordsOf('/clint', NOTHING), [])
  assert.deepEqual(wordsOf('scene tokyo', NOTHING), ['tokyo'])
  assert.deepEqual(wordsOf('toggle tokyo', NOTHING), ['toggle', 'tokyo'])
  assert.deepEqual(wordsOf('toggle xmas heavy', NOTHING), ['toggle', 'xmas', 'heavy'])
})

test('a shortcut turns its own scene on, and off where it was showing', () => {
  const xmas = { scene: 'xmas', fall: 'heavy' } as const

  assert.deepEqual(wordsOf('toggle xmas', NOTHING), ['xmas'])
  assert.deepEqual(wordsOf('toggle xmas', xmas), ['off'])
  assert.deepEqual(wordsOf('toggle chatsubo', xmas), ['chatsubo'])
  assert.deepEqual(wordsOf('toggle winter', { scene: 'off', fall: 'light' }), ['winter'])
})

test('the scene it switches to is the one kept', { skip: !existsSync(CLINT) }, () => {
  writeState(NOTHING)
  const set = run('scene', 'chatsubo', 'heavy')

  assert.equal(set.status, 0)
  assert.match(set.stdout, /chatsubo/)
  assert.deepEqual(readState(), { scene: 'chatsubo', fall: 'heavy' })
  assert.equal(run('toggle', 'xmas').status, 0)
  assert.deepEqual(readState(), { scene: 'xmas', fall: 'heavy' })
  assert.equal(run('toggle', 'xmas').status, 0)
  assert.deepEqual(readState(), { scene: 'off', fall: 'heavy' })
  assert.equal(run('scene', 'tokyo').status, 2)
  assert.deepEqual(readState(), { scene: 'off', fall: 'heavy' })
})
