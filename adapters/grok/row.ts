import { statusOf } from '../agy/strip.ts'
import type { Moment } from '../agy/strip.ts'

/**
 * A scene as Grok Build's status line shows it: the row under the prompt. The
 * drawing is the Antigravity adapter's, a few lines of colored text; here is
 * only what Grok does its own way, as its guide says and 2.0.25 did.
 */

/** What is read of the session Grok pipes in; any of it may be missing. */
export type Session = {
  session_id?: unknown
  /** There only while a turn runs. */
  prompt_id?: unknown
  /** There only while a turn runs: `{ "started_at_ms": … }`. */
  turn?: unknown
}

/** Grok cuts each line of the row at this many characters, the codes that color it among them. */
export const LINE_LIMIT = 1024

/**
 * A line is longer the more of its lights glow. So that a strip keeps one
 * width while it twinkles, its width is settled at these moments, the same
 * ones every time, and not at the moment that is drawn.
 */
const TRIED_MS = Array.from({ length: 24 }, (_, at) => at * 1300)
/** What a line stays under the limit by at the moments tried, for those that were not: a few more bulbs glowing. */
const SPARE = 160

/** Whether a turn is running, as the session says it. A command run with `!` is a turn too. */
export function isWorking({ prompt_id: prompt, turn }: Session): boolean {
  const { started_at_ms: started } = (typeof turn === 'object' && turn !== null ? turn : {}) as {
    started_at_ms?: unknown
  }

  return typeof started === 'number' || (typeof prompt === 'string' && prompt !== '')
}

/** What the scene's word is picked by: the turn, so that each turn has a word of its own. */
export function conversationOf({ session_id: session, prompt_id: prompt }: Session): string {
  return [session, prompt].filter(part => typeof part === 'string').join(' ')
}

/** The columns, no more than the moment's, at which none of its lines is longer than `limit`; 0 for none. */
function widthOf(moment: Moment, limit: number): number {
  let { columns } = moment
  while (columns >= 1) {
    const longest = Math.max(...statusOf({ ...moment, columns }).split('\n').map(line => line.length))
    if (longest <= limit) {
      return columns
    }
    // Narrower by the share it is over, and by a column at the least so that this ends.
    columns = Math.min(columns - 1, Math.floor((columns * limit) / longest))
  }

  return 0
}

/** The columns a moment's row keeps to through all the moments tried, no more than its own. */
function settled(moment: Moment): number {
  let columns = Math.floor(moment.columns)
  for (const ms of TRIED_MS) {
    columns = widthOf({ ...moment, ms, columns }, LINE_LIMIT - SPARE)
  }

  return columns
}

/**
 * The row for this moment: the scene's strip and, while a turn runs, its word.
 * A strand of lights changes color every few cells, and on a wide terminal
 * that is more than Grok keeps of a line. It is then drawn in the 256 colors,
 * each told in half the characters, and where that is still too long, for
 * fewer columns: it ends early rather than be cut in the middle of a color.
 */
export function rowOf(moment: Moment): string {
  let fit = moment
  if ((moment.depth ?? 'true') === 'true') {
    // Settled without the word, so that the colors stay as they are when a turn starts.
    const bare = { ...moment, isWorking: false }
    const coarse = { ...bare, depth: '256' as const }
    const columns = settled(bare)
    if (columns < Math.floor(moment.columns) && settled(coarse) > columns) {
      fit = { ...moment, depth: '256' }
    }
  }
  // A moment longer than any that was tried is drawn narrower, this once.
  const columns = widthOf({ ...fit, columns: settled(fit) }, LINE_LIMIT)

  return columns >= 1 ? statusOf({ ...fit, columns }) : ''
}
