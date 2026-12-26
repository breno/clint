import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'

import type { Session } from './row.ts'

/**
 * Grok Build's status line command: `node statusline.ts`, named as `command`
 * under `[ui.status_line]` in `~/.grok/config.toml`. Grok runs it when the
 * session's state changes, a few times a second while a turn runs and, with a
 * `refresh_interval`, on a timer. It pipes the session in as JSON, says how
 * wide the row is in `COLUMNS`, and shows what is printed under the prompt.
 * This prints the strip of the scene that is showing, and nothing for no
 * scene, which takes the row away.
 *
 * Words after the file's name are a status line command to keep, as it would
 * be typed: it is given the same JSON, and what it prints goes under the strip.
 *
 * It never fails aloud: a line that cannot be drawn is a line left out.
 */

/** The width to draw for where nothing says how wide the row is. */
const COLUMNS = 80
/** A kept command gets this long, inside the ten seconds Grok gives the whole line. */
const KEPT_MS = 8000

/** What was piped in. Nothing where a person ran the command by hand, or nothing can be read. */
function piped(): string {
  try {
    return process.stdin.isTTY ? '' : readFileSync(0, 'utf8')
  } catch {
    return ''
  }
}

function sessionOf(text: string): Session {
  try {
    const session: unknown = JSON.parse(text)

    return typeof session === 'object' && session !== null ? (session as Session) : {}
  } catch {
    return {}
  }
}

/** The row's width: as Grok says it in `COLUMNS`, or else as the terminal does. */
function columns(): number {
  for (const width of [Number(process.env.COLUMNS), process.stdout.columns]) {
    if (typeof width === 'number' && width >= 1) {
      return Math.floor(width)
    }
  }

  return COLUMNS
}

/**
 * What the command to keep prints, given the same session. Its words are run
 * as they stand: the shell Grok runs this line in has read them once already.
 */
function kept([program, ...words]: string[], input: string): string {
  if (program === undefined) {
    return ''
  }
  const { stdout } = spawnSync(program, words, {
    input,
    encoding: 'utf8',
    timeout: KEPT_MS,
    stdio: ['pipe', 'pipe', 'ignore'],
  })

  return (stdout ?? '').replace(/\n+$/, '')
}

// Grok may stop listening before the line is written.
process.stdout.on('error', () => {})

const input = piped()
let strip = ''
try {
  // Loaded here, so that an install with a piece missing draws nothing rather than fail aloud.
  const { readShowing } = await import('../../cli/state.ts')
  const { conversationOf, isWorking, rowOf } = await import('./row.ts')
  const { depthBy } = await import('../../cli/ink.ts')
  const { isDarkBy } = await import('../../cli/probe.ts')
  const session = sessionOf(input)
  strip = rowOf({
    showing: readShowing(),
    columns: columns(),
    ms: Date.now(),
    // As the wrapper tells them: `CLINT_THEME`, else `COLORFGBG`, else dark; `NO_COLOR` and `COLORTERM`.
    isDark: isDarkBy(process.env, undefined),
    depth: depthBy(process.env),
    isWorking: isWorking(session),
    conversation: conversationOf(session),
  })
} catch {
  // No strip this time.
}
try {
  const lines = [strip, kept(process.argv.slice(2), input)].filter(Boolean)
  if (lines.length > 0) {
    process.stdout.write(`${lines.join('\n')}\n`)
  }
} catch {
  // Nothing to say it to.
}
