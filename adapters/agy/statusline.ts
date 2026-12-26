import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'

/**
 * agy's status line command: `node statusline.ts`, named in `statusLine.command`
 * of `~/.gemini/antigravity-cli/settings.json`. agy runs it whenever its state
 * changes, pipes it the session as JSON and shows what it prints under the
 * prompt. It prints the strip of the scene that is showing, and nothing for no
 * scene.
 *
 * Words after the file's name are a status line command to keep, as it would
 * be typed: it is given the same JSON, and what it prints goes under the strip.
 *
 * It never fails aloud: a line that cannot be drawn is a line left out.
 */

/** What is read of the session agy pipes in; any of it may be missing. */
type Session = {
  terminal_width?: unknown
  agent_state?: unknown
  conversation_id?: unknown
}

/** The states in which a turn is running. */
const WORKING = ['working', 'tool_use']
/** The width to draw for where nothing says how wide the terminal is. */
const COLUMNS = 80
/** A kept command gets this long, inside the five seconds agy gives the whole line. */
const KEPT_MS = 4000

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

/** The terminal's width: as agy says it, or else as the terminal does. */
function columnsOf({ terminal_width: width }: Session): number {
  for (const columns of [width, Number(process.env.COLUMNS), process.stdout.columns]) {
    if (typeof columns === 'number' && columns >= 1) {
      return Math.floor(columns)
    }
  }

  return COLUMNS
}

/**
 * What the command to keep prints, given the same session. Its words are run
 * as they stand: the shell agy runs this line in has read them once already.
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

// agy may stop listening before the line is written.
process.stdout.on('error', () => {})

const input = piped()
let strip = ''
try {
  // Loaded here, so that an install with a piece missing draws nothing rather than fail aloud.
  const { readShowing } = await import('../../cli/state.ts')
  const { statusOf } = await import('./strip.ts')
  const { depthBy } = await import('../../cli/ink.ts')
  const { isDarkBy } = await import('../../cli/probe.ts')
  const session = sessionOf(input)
  strip = statusOf({
    showing: readShowing(),
    columns: columnsOf(session),
    ms: Date.now(),
    // As the wrapper tells them: `CLINT_THEME`, else `COLORFGBG`, else dark; `NO_COLOR` and `COLORTERM`.
    isDark: isDarkBy(process.env, undefined),
    depth: depthBy(process.env),
    isWorking: WORKING.includes(String(session.agent_state)),
    conversation: String(session.conversation_id ?? ''),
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
