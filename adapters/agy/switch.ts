import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

import { SCENE_WORDS } from '../claude-code/hooks/lib/showing.ts'
import { FALLS } from '../claude-code/hooks/scenes.ts'

/**
 * What agy's slash command runs. A plugin has no command of its own in agy:
 * `/clint` is a skill, which the model reads and carries out by running this.
 * It turns what was typed into the words `clint` takes, and leaves the
 * switching, and what to say of it, to that command.
 *
 *   node switch.ts [scene] [<a scene's name>|next|auto|off] [light|normal|heavy|storm]
 *   node switch.ts words [on|off]
 */

/**
 * Every word `/clint` takes. The `clint` skills list them, and have the model
 * put no other word into the command it runs.
 */
export const WORDS: readonly string[] = ['scene', ...SCENE_WORDS, ...FALLS, 'words', 'on']

/** The `clint` command line, which keeps the scene for every program that reads it. */
const CLINT = fileURLToPath(new URL('../../cli/clint.ts', import.meta.url))

/** The words to hand `clint scene` for what was typed. After `words` they are the whole command. */
export function wordsOf(typed: string): string[] {
  const words = typed.trim().toLowerCase().split(/\s+/).filter(Boolean)
  // The model may hand over the whole line, the command's own name included.
  if (words[0]?.replace(/^\//, '') === 'clint') {
    words.shift()
  }

  return words[0] === 'scene' ? words.slice(1) : words
}

if (import.meta.main) {
  const words = wordsOf(process.argv.slice(2).join(' '))
  const command = words[0] === 'words' ? words : ['scene', ...words]
  const { status } = spawnSync(process.execPath, [CLINT, ...command], {
    stdio: 'inherit',
  })
  process.exitCode = status ?? 1
}
