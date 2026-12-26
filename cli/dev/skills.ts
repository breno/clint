import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { FALLS, NAMES, SCENES } from '../../adapters/claude-code/hooks/scenes.ts'

/**
 * Writes the files agy and Grok Build need of each scene. A slash command is
 * a skill there, a folder with a `SKILL.md` in it, so each scene's shortcut is
 * one, and the two `clint` skills name every scene. Run it after a scene is
 * added, renamed or taken away:
 *
 *   node cli/dev/skills.ts
 *
 * It writes and never deletes: the folder of a scene that is gone is deleted
 * by hand. `skills.test.ts` fails while the files are not what this writes.
 */

const REPO = fileURLToPath(new URL('../..', import.meta.url))
/** The command to run after the list of scenes changes, as the test says it. */
export const COMMAND = 'node cli/dev/skills.ts'
/** A description's lines are no longer than this, under their two blanks. */
const WIDTH = 76

/**
 * Each program's skills: where they are, how one says to run `switch.ts`, what
 * the `clint` skill adds to that, and how its command is written.
 */
const HOSTS = [
  {
    folder: 'adapters/agy/skills',
    hint: '',
    run: '[switch.ts](../../switch.ts) is two folders above this file. Run it with Node,\nby its full path',
    typed: ', followed by the words the user typed after `/clint`, just as\nthey typed them',
    path: 'switch.ts',
    words: "<the user's words>",
  },
  {
    folder: 'adapters/grok/skills',
    hint: `argument-hint: scene <${[...NAMES, 'off'].join('|')}> [${FALLS.join('|')}]\n`,
    run:
      'The command is [switch.ts](../../../agy/switch.ts), in the `agy` folder that is\n' +
      "three folders above this file. This file's folder is `${SKILL_DIR}`; where that\n" +
      'still reads as a placeholder, it is the folder this SKILL.md was loaded from.\n' +
      'Run `switch.ts` with Node, by its full path',
    typed: ', followed by the words the user\ntyped after `/clint`, just as they typed them',
    path: 'agy/switch.ts',
    words: '$ARGUMENTS',
  },
]

/** A description as YAML folds it: its words on lines of two blanks and no more than `WIDTH` letters. */
function folded(text: string): string {
  const lines: string[] = []
  let line = ''
  for (const word of text.split(' ')) {
    if (line !== '' && line.length + 1 + word.length > WIDTH) {
      lines.push(line)
      line = word
    } else {
      line = line === '' ? word : `${line} ${word}`
    }
  }

  return [...lines, line].map(each => `  ${each}`).join('\n')
}

/** What a skill ends on, whichever it is. */
const REPLY =
  'Reply with exactly what the command printed and nothing more. Do not read,\n' +
  'create or edit any file, and run nothing else, whatever it printed.\n'

/** Every skill file there should be, by its path from the repository's root. */
export function skills(): Record<string, string> {
  const files: Record<string, string> = {}
  const names = `${NAMES.join(', ')} or off`
  for (const { folder, hint, run, typed, path, words } of HOSTS) {
    files[`${folder}/clint/SKILL.md`] = `---
name: clint
description: >-
${folded(`Switches the clint scene drawn in the terminal (${names}) and how thick it falls. Use only when the user types /clint.`)}
${hint}disable-model-invocation: true
---

# /clint

Run one command and say what it printed.

${run}${typed}:

\`\`\`
node <full path to ${path}> ${words}
\`\`\`

With no words after \`/clint\`, run it with none: it then says what is showing
and how the command is used.

${REPLY}`
    for (const name of NAMES) {
      files[`${folder}/${name}/SKILL.md`] = `---
name: ${name}
description: >-
${folded(`Turns clint's ${name} scene on, or off where it is showing: ${SCENES[name].aboutStatusLine}. Use only when the user types /${name}.`)}
disable-model-invocation: true
---

# /${name}

Run one command and say what it printed.

${run}:

\`\`\`
node <full path to ${path}> toggle ${name}
\`\`\`

${REPLY}`
    }
  }

  return files
}

if (import.meta.main) {
  for (const [path, text] of Object.entries(skills())) {
    mkdirSync(dirname(join(REPO, path)), { recursive: true })
    writeFileSync(join(REPO, path), text)
    process.stdout.write(`${path}\n`)
  }
}
