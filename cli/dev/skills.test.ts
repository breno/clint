import assert from 'node:assert/strict'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { COMMAND, skills } from './skills.ts'

/**
 * The skills of agy and Grok Build are files, written from the list of scenes
 * by `skills.ts`. These fail while the two are out of step, and say what to do.
 */

const REPO = fileURLToPath(new URL('../..', import.meta.url))

test('each skill of agy and Grok is what the list of scenes makes it', () => {
  const stale = Object.entries(skills())
    .filter(([path, text]) => !existsSync(join(REPO, path)) || readFileSync(join(REPO, path), 'utf8') !== text)
    .map(([path]) => path)

  assert.deepEqual(stale, [], `not what the scenes in scenes.ts make them. Run: ${COMMAND}`)
})

test('there is no skill left over from a scene that is gone', () => {
  const wanted = Object.keys(skills()).map(path => dirname(path))
  const left = [...new Set(wanted.map(folder => dirname(folder)))].flatMap(skills =>
    readdirSync(join(REPO, skills))
      .map(name => `${skills}/${name}`)
      .filter(folder => !wanted.includes(folder)),
  )

  assert.deepEqual(left, [], 'no scene in scenes.ts has this name: delete the folder')
})
