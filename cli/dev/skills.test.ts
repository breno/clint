import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { COMMAND, skills } from './skills.ts'

/**
 * The `/clint` skills of agy and Grok Build are files, written from the list of
 * scenes by `skills.ts`. This fails while the two are out of step, and says what
 * to do.
 */

const REPO = fileURLToPath(new URL('../..', import.meta.url))

test('the /clint skill of agy and of Grok is what the list of scenes makes it', () => {
  const stale = Object.entries(skills())
    .filter(([path, text]) => !existsSync(join(REPO, path)) || readFileSync(join(REPO, path), 'utf8') !== text)
    .map(([path]) => path)

  assert.deepEqual(stale, [], `not what the scenes in scenes.ts make them. Run: ${COMMAND}`)
})
