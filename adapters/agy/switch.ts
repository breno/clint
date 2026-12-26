import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

import { FALLS, NAMES, isSceneName } from '../claude-code/hooks/scenes.ts'
import { toggled } from '../claude-code/hooks/lib/showing.ts'
import type { Showing } from '../claude-code/hooks/lib/showing.ts'
import { readState } from '../../cli/state.ts'

/**
 * What agy's slash commands run. A plugin has no command of its own in agy:
 * `/clint` and the shortcuts are skills, which the model reads and carries out
 * by running this. It turns what was typed into the words `clint scene` takes,
 * and leaves the switching, and what to say of it, to that command.
 *
 *   node switch.ts [scene] [<a scene's name>|off] [light|normal|heavy]
 *   node switch.ts toggle <a scene's name>
 */

/**
 * Every word `/clint` takes. The `clint` skills list them, and have the model
 * put no other word into the command it runs.
 */
export const WORDS: readonly string[] = ['scene', ...NAMES, 'off', ...FALLS]

/** The `clint` command line, which keeps the scene for every program that reads it. */
const CLINT = fileURLToPath(new URL('../../cli/clint.ts', import.meta.url))

/** The words to hand `clint scene` for what was typed, given what is showing. */
export function wordsOf(typed: string, now: Showing): string[] {
  const words = typed.trim().toLowerCase().split(/\s+/).filter(Boolean)
  // The model may hand over the whole line, the command's own name included.
  if (words[0]?.replace(/^\//, '') === 'clint') {
    words.shift()
  }
  const [verb, name] = words
  // A shortcut: its own scene on, or off where its own was showing.
  if (verb === 'toggle' && words.length === 2 && isSceneName(name)) {
    return [toggled(now, name).scene]
  }

  return verb === 'scene' ? words.slice(1) : words
}

if (import.meta.main) {
  const words = wordsOf(process.argv.slice(2).join(' '), readState())
  const { status } = spawnSync(process.execPath, [CLINT, 'scene', ...words], {
    stdio: 'inherit',
  })
  process.exitCode = status ?? 1
}
