import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { NOTHING, asked, askedWords } from '../claude-code/hooks/lib/showing.ts'
import { FALLS, NAMES } from '../claude-code/hooks/scenes.ts'
import { readState, writeState } from '../../cli/state.ts'
import { WORDS, wordsOf } from './switch.ts'

const COMMAND = fileURLToPath(new URL('./switch.ts', import.meta.url))
/** The command line `switch.ts` hands its words to. Where it is not there yet, only the words are tested. */
const CLINT = fileURLToPath(new URL('../../cli/clint.ts', import.meta.url))

/** The `/clint` skill of each program that has one. Each tells a model what to put after the command. */
const CLINT_SKILLS = ['./skills/clint/SKILL.md', '../grok/skills/clint/SKILL.md']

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

test('what is typed after words goes to `clint words`', () => {
  assert.deepEqual(wordsOf('words off', NOTHING), ['words', 'off'])
  assert.deepEqual(wordsOf('/clint Words ON', NOTHING), ['words', 'on'])
  assert.deepEqual(wordsOf('words', NOTHING), ['words'])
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
  // The words are turned off by themselves, and a shortcut leaves them so.
  assert.equal(run('words', 'off').stdout, 'Words: off. The program keeps its own.\n')
  assert.equal(run('toggle', 'xmas').status, 0)
  assert.deepEqual(readState(), { scene: 'xmas', fall: 'heavy', words: 'off' })
  assert.match(run('words').stdout, /^Words: off\./)
  assert.equal(run('words', 'tokyo').status, 2)
  writeState({ scene: 'off', fall: 'heavy' })
  assert.equal(run('scene', 'tokyo').status, 2)
  assert.equal(run('xmas;', 'tokyo').status, 2)
  assert.deepEqual(readState(), { scene: 'off', fall: 'heavy' })
})

test('each /clint skill lists just the words this takes, and puts nothing that was typed into its command', () => {
  // Every scene, every fall, `auto`, `off`, `on`, `scene` and `words`: a scene that is added is one of the words.
  assert.deepEqual(WORDS, ['scene', ...NAMES, 'auto', 'off', ...FALLS, 'words', 'on'])
  // Each is taken when it is typed alone, or after `words`, and a word that is not one of them is
  // refused, by what this hands the words to: `clint`, which asks `asked` and `askedWords`.
  const isScene = (word: string) => asked(wordsOf(word, NOTHING).join(' '), NOTHING) !== 'usage'
  const isTaken = (word: string) =>
    isScene(word) || [word, `words ${word}`].some(line => ['ask', 'on', 'off'].includes(askedWords(line) ?? ''))
  assert.deepEqual(WORDS.filter(word => !isTaken(word)), [])
  for (const word of ['tokyo', 'toggle', 'help', 'wrap', '--version', ';', 'xmas;', '$(id)', '`id`']) {
    assert.ok(!isTaken(word) && !WORDS.includes(word), word)
  }

  for (const path of CLINT_SKILLS) {
    const skill = readFileSync(new URL(path, import.meta.url), 'utf8')
    // The list is the one paragraph that is words in backticks and nothing else.
    const lists = skill.split('\n\n').filter(paragraph => /^(`[^`\s]+`,?\s*)+$/.test(paragraph))
    assert.equal(lists.length, 1, path)
    assert.deepEqual([...(lists[0] ?? '').matchAll(/`([^`]+)`/g)].map(([, word]) => word), WORDS, path)

    // The command is the script and words from that list. The user's own are not written into it.
    const fenced = [...skill.matchAll(/```\n([\s\S]*?)\n```/g)].map(([, command]) => command)
    assert.equal(fenced.length, 1, path)
    assert.match(fenced[0] ?? '', /^node <full path to (agy\/)?switch\.ts> <words from the list>$/, path)
    // And the rule for anything else, however its lines are broken.
    assert.match(skill.replace(/\s+/g, ' '), /anything that is not in the list, run the command with no words/, path)
  }
})
