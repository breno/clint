import { readFileSync } from 'node:fs'

import { ruling } from '../adapters/claude-code/hooks/lib/auto.ts'
import { USAGE, WORDS_USAGE, asked, askedWords, describe, describeWords } from '../adapters/claude-code/hooks/lib/showing.ts'
import type { Kept } from '../adapters/claude-code/hooks/lib/showing.ts'
import { FALLS } from '../adapters/claude-code/hooks/scenes.ts'
import { readIdle, readState, statePath, writeState } from './state.ts'

/**
 * The clint command line. `scene` picks what is showing, for every program
 * that reads the kept scene, and `words` whether its words show; `wrap` runs a program with the backdrop drawn
 * around it.
 *
 * `scene`, `words` and `help` need nothing installed: what `wrap` draws with is loaded
 * only when it runs.
 */

const SCENE = USAGE.replace('/clint', 'clint')
const WORDS = WORDS_USAGE.replace('/clint', 'clint')
const IDLE = 'Usage: clint idle [<minutes>|off]'

const HELP = `clint: scenes for the terminal.

  ${SCENE.replace('Usage: ', '')}
                                  pick the scene and how thick it falls;
                                  auto goes by the date and the hour, and
                                  next is the scene after the one showing;
                                  with no words, say what is showing
  ${WORDS.replace('Usage: ', '')}            show the scene's words, or leave the program's
                                  own; the scene stays
  clint wrap <command> [args...]  run a program with the scene falling around it;
                                  the first time, with no scene ever picked, it
                                  shows them first: CLINT_NO_PICKER=1 stops that
  clint idle [<minutes>|off]      experimental: after so long with no key and no
                                  output, give the scene the whole screen under
                                  wrap, until a key; with no words, say what is set
  clint play [scene] [${FALLS.join('|')}]
                                  watch a scene alone in the terminal, with no
                                  agent; a key ends it, and what is kept stays
  clint pick                      look through the scenes one at a time: the
                                  arrows move, Enter keeps the one showing,
                                  any other key leaves what is kept
  clint doctor                    what is installed and what the terminal can do,
                                  to read or to paste into a report
  clint version
  clint help

The scene is kept in ${statePath()}
and a running wrapper picks a change up within a second.
`

/** Sets what is showing from the words given, or says what is. Returns the exit code. */
function scene(words: string[]): number {
  const now = readState()
  const next = asked(words.join(' ').toLowerCase(), now)
  if (next === 'usage') {
    process.stderr.write(`${SCENE}\n`)

    return 2
  }
  if (next === 'ask') {
    const rule = now.scene === 'auto' ? `${ruling()}\n` : ''
    const own = now.words === 'off' ? `${describeWords(now.words)}\n` : ''
    process.stdout.write(`${describe(now)}\n${rule}${own}${SCENE}\n`)

    return 0
  }

  return keep(next, describe(next))
}

/** Sets whether the scene's words show, or says whether they do. Returns the exit code. */
function words(typed: string[]): number {
  const now = readState()
  const next = askedWords(`words ${typed.join(' ').toLowerCase()}`)
  if (next === 'on' || next === 'off') {
    return keep({ ...now, words: next }, describeWords(next))
  }
  if (next === 'ask') {
    process.stdout.write(`${describeWords(now.words)}\n${WORDS}\n`)

    return 0
  }
  process.stderr.write(`${WORDS}\n`)

  return 2
}

/** Keeps what was picked, and says it. Returns the exit code. */
function keep(next: Kept, said: string, idle = readIdle()): number {
  try {
    writeState(next, idle)
  } catch (error) {
    process.stderr.write(`clint: the scene could not be kept in ${statePath()}: ${reasonOf(error)}\n`)

    return 1
  }
  process.stdout.write(`${said}\n`)

  return 0
}

/** Sets after how many minutes the scene takes the whole screen, or says what is set. Returns the exit code. */
function idle([word, ...rest]: string[]): number {
  const say = (minutes: number) => (minutes === 0 ? 'Idle: off.' : `Idle: ${minutes} ${minutes === 1 ? 'minute' : 'minutes'}.`)
  if (word === undefined) {
    process.stdout.write(`${say(readIdle())}\n${IDLE}\n`)

    return 0
  }
  // A day at most.
  const minutes = word === 'off' ? 0 : /^[1-9]\d{0,3}$/.test(word) ? Number(word) : Number.NaN
  if (rest.length > 0 || !(minutes <= 1440)) {
    process.stderr.write(`${IDLE}\n`)

    return 2
  }

  return keep(readState(), say(minutes), minutes)
}

/** Which clint this is, as its package says. */
function version(): string {
  try {
    const kept: unknown = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'))

    return String((kept as { version?: unknown }).version ?? 'unknown')
  } catch {
    return 'unknown'
  }
}

function reasonOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

async function main(argv: string[]): Promise<number> {
  const [command, ...rest] = argv
  switch (command) {
    case undefined:
    case 'help':
    case '-h':
    case '--help':
      process.stdout.write(HELP)

      return 0
    case 'version':
    case '-v':
    case '--version':
      process.stdout.write(`clint ${version()}\n`)

      return 0
    case 'scene':
      return scene(rest)
    case 'words':
      return words(rest)
    case 'wrap': {
      const [program, ...args] = rest
      if (program === undefined) {
        process.stderr.write('Usage: clint wrap <command> [args...]\n')

        return 2
      }
      const { wrap } = await import('./wrap.ts')

      // Nothing the wrapper leaves behind may keep this process up once the program is gone.
      process.exit(await wrap(program, args))
    }
    case 'idle':
      return idle(rest)
    case 'play':
      return (await import('./play.ts')).play(rest)
    case 'pick':
      return (await import('./pick.ts')).pick(rest, keep)
    case 'doctor':
      return (await import('./doctor.ts')).doctor(version())
    default:
      process.stderr.write(`clint: no such command: ${command}\n\n${HELP}`)

      return 2
  }
}

process.exitCode = await main(process.argv.slice(2))
