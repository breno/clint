import { constants as os } from 'node:os'

import { painted } from '../adapters/agy/strip.ts'
import type { Cell } from '../adapters/claude-code/hooks/lib/cells.ts'
import { FRAME_MS, asked, backdropOf, resolved, stripOf, stripRowsOf } from '../adapters/claude-code/hooks/lib/showing.ts'
import type { Showing } from '../adapters/claude-code/hooks/lib/showing.ts'
import { FALLS, NAMES, SCENES, isSceneName } from '../adapters/claude-code/hooks/scenes.ts'
import type { SceneName } from '../adapters/claude-code/hooks/scenes.ts'
import { depthBy } from './ink.ts'
import type { Depth } from './ink.ts'
import { isDarkBy, probe, withoutLate } from './probe.ts'
import { readState } from './state.ts'

/**
 * `clint play`: a scene alone on the terminal's other screen, with no agent:
 * its backdrop over the whole window, its strip above a prompt, and its words
 * in turn. It keeps nothing, so what is showing elsewhere stays.
 */

const USAGE = `Usage: clint play [${NAMES.join('|')}] [${FALLS.join('|')}]`

/** How long the terminal has to say what its background is. */
const PROBE_MS = 1000
/** How long a word stands before the next. */
export const WORD_MS = 3000
/** How long it says at the start what ends it. */
export const HINT_MS = 5000
/** Greys that read on a dark and on a light ground: the words, and the fainter hint. */
const TEXT_INKS = ['#8791a3', '#6b7280'] as const

export type Moment = {
  scene: SceneName
  fall: Showing['fall']
  columns: number
  rows: number
  /** How long it has played. */
  ms: number
  isDark: boolean
  depth: Depth
}

/** The whole window at one moment, a line a row, each as wide as the window: it covers the frame before. */
export function frameOf({ scene, fall, columns, rows, ms, isDark, depth }: Moment): string[] {
  const { doing, strip } = SCENES[scene]
  const backdrop = backdropOf({ scene, fall }, columns, rows, ms, isDark)
  // A strip moves at its own pace, as it does above an agent's prompt.
  const pace = strip?.frameMs ?? FRAME_MS
  const band = stripOf(scene, columns, Math.floor(ms / pace) * pace)

  // From the foot of the window up: the hint, the prompt, the strip, the word.
  const promptAt = rows - 2
  const bandAt = promptAt - stripRowsOf(scene)
  const word = doing[Math.floor(ms / WORD_MS) % doing.length]
  const texts = [
    { y: bandAt - 1, text: word === undefined ? '' : `* ${word}\u2026`, ink: 0 },
    { y: promptAt, text: '>', ink: 0 },
    { y: rows - 1, text: ms < HINT_MS ? `${scene}, ${fall}: any key ends it` : '', ink: 1 },
  ]
  /** The strip has its rows to itself, and a text a blank after it. */
  const isOpen = ({ x, y }: Cell) =>
    !(y >= bandAt && y < promptAt) && !texts.some(line => line.y === y && line.text !== '' && x <= line.text.length)

  const bandInk = backdrop.inks.length
  const textInk = bandInk + band.inks.length
  const cells: Cell[] = [
    ...backdrop.cells.filter(isOpen),
    ...band.cells.map(cell => ({ ...cell, y: cell.y + bandAt, ink: cell.ink + bandInk })),
    ...texts.flatMap(({ y, text, ink }) => [...text].map((glyph, x) => ({ x, y, glyph, ink: textInk + ink }))),
    // A blank at the end of each row that has nothing there, so that every row is whole.
    ...Array.from({ length: rows }, (_, y) => ({ x: columns - 1, y, glyph: ' ', ink: 0 })),
  ]

  return painted(cells, [...backdrop.inks, ...band.inks, ...TEXT_INKS], columns, rows, depth)
}

/** Plays a scene until a key or a signal ends it, and leaves the terminal as it was. Returns the exit code. */
export async function play(words: string[]): Promise<number> {
  const kept = readState()
  const wanted = asked(words.join(' ').toLowerCase(), kept)
  if (wanted === 'usage') {
    process.stderr.write(`${USAGE}\n`)

    return 2
  }
  // Under `auto`, the scene that is due now.
  const { scene, fall } = resolved(wanted === 'ask' ? kept : wanted, new Date())
  if (!isSceneName(scene)) {
    process.stderr.write(`clint: name a scene to play.\n${USAGE}\n`)

    return 2
  }
  const { env, stdin, stdout } = process
  if (!stdin.isTTY || !stdout.isTTY) {
    process.stderr.write('clint: play needs a terminal to draw on.\n')

    return 1
  }

  const { promise: ending, resolve: end } = Promise.withResolvers<number>()
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGQUIT'] as const) {
    process.on(signal, () => end(128 + os.signals[signal]))
  }
  // A window that closed takes the terminal with it. Made now, since making this stream blocks once it is gone.
  void process.stderr
  // That is a hang-up, whether the signal is first to say so or a write that fails.
  const gone = 128 + os.signals.SIGHUP
  stdout.on('error', () => end(gone))
  stdin.on('error', () => end(gone))
  stdin.setRawMode(true)
  const probed = await probe(stdin, stdout, PROBE_MS)

  const own = withoutLate(probed)
  const typed = (bytes: Buffer) => {
    if (own(bytes).length > 0) {
      end(0)
    }
  }
  typed(probed.typed)
  stdin.on('data', typed)
  stdin.resume()

  const since = performance.now()
  const look = { isDark: isDarkBy(env, probed.isDark), depth: depthBy(env) }
  let failure: unknown
  const draw = () => {
    // A slow line still has the last frame to send.
    if (stdout.writableNeedDrain) {
      return
    }
    let frame: string[]
    try {
      const { columns, rows } = stdout
      frame = frameOf({ scene, fall, columns, rows, ms: performance.now() - since, ...look })
    } catch (error) {
      // Most likely a scene that is still being written.
      failure = error
      end(1)

      return
    }
    try {
      stdout.write(`\x1b[?2026h${frame.map((row, y) => `\x1b[${y + 1}H${row}`).join('')}\x1b[?2026l`)
    } catch {
      end(gone)
    }
  }
  // The other screen, with the cursor out of sight.
  stdout.write('\x1b[?1049h\x1b[?25l')
  draw()
  const frames = setInterval(draw, FRAME_MS)
  stdout.on('resize', draw)

  const code = await ending
  clearInterval(frames)
  stdout.off('resize', draw)
  stdin.off('data', typed)
  try {
    stdout.write('\x1b[?25h\x1b[0m\x1b[?1049l')
    stdin.setRawMode(false)
  } catch {
    // The terminal is gone, and there is nothing to put back.
  }
  stdin.pause()
  if (failure !== undefined) {
    process.stderr.write(`clint: ${scene} could not be drawn: ${failure instanceof Error ? failure.stack : String(failure)}\n`)
  }

  return code
}
