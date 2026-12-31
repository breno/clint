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
import type { Probed } from './probe.ts'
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
/** The picker's box, on a dark and on a light ground: its frame and plain text, then what is bold in it. */
const BOX_INKS = { dark: ['#aab2c0', '#ffffff'], light: ['#4b5563', '#000000'] } as const
/** From the box's frame to its text, on either side. */
const BOX_PAD = 3

/** What plays: a scene, and how thick it falls. */
export type Playing = { scene: SceneName; fall: Showing['fall'] }

/** A run of a line's text. What it names is bold. */
export type Span = { text: string; isBold?: boolean }

/** The lines that stand for as long as it plays: the first rows of the window and its last, or a box in the middle. */
export type Lines = { head?: string[]; foot?: Span[]; box?: Span[][] }

export type Moment = Playing & {
  columns: number
  rows: number
  /** How long it has played. */
  ms: number
  isDark: boolean
  depth: Depth
  /** What `clint pick` says: it stands in place of the hint that goes. */
  lines?: Lines
}

/** The box around these lines: its cells, blanks and all, and whether a cell is its own or right beside it. */
function boxOf(lines: Span[][], columns: number, rows: number, ink: number): { cells: Cell[]; isNear: (cell: Cell) => boolean } {
  const wide = Math.max(...lines.map(spans => spans.reduce((sum, { text }) => sum + text.length, 0)))
  const [width, height] = [wide + 2 * BOX_PAD + 2, lines.length + 2]
  const [left, top] = [Math.floor((columns - width) / 2), Math.floor((rows - height) / 2)]
  const edge = '\u2500'.repeat(width - 2)
  const line = (y: number, spans: Span[]) =>
    spans.flatMap(({ text, isBold = false }) => [...text].map(glyph => ({ glyph, isBold, y: top + y, ink: isBold ? ink + 1 : ink })))
      .map((cell, x) => ({ ...cell, x: left + x }))
  const pad = ' '.repeat(BOX_PAD)

  return {
    cells: [
      ...line(0, [{ text: `\u256d${edge}\u256e` }]),
      ...lines.flatMap((spans, y) => {
        const rest = wide - spans.reduce((sum, { text }) => sum + text.length, 0)

        return line(y + 1, [{ text: `\u2502${pad}` }, ...spans, { text: `${' '.repeat(rest)}${pad}\u2502` }])
      }),
      ...line(height - 1, [{ text: `\u2570${edge}\u256f` }]),
    ],
    isNear: ({ x, y }) => x >= left - 2 && x < left + width + 2 && y >= top - 1 && y <= top + height,
  }
}

/** The whole window at one moment, a line a row, each as wide as the window: it covers the frame before. */
export function frameOf({ scene, fall, columns, rows, ms, isDark, depth, lines }: Moment): string[] {
  const { doing, strip } = SCENES[scene]
  const backdrop = backdropOf({ scene, fall }, columns, rows, ms, isDark)
  // A strip moves at its own pace, as it does above an agent's prompt.
  const pace = strip?.frameMs ?? FRAME_MS
  const band = stripOf(scene, columns, Math.floor(ms / pace) * pace)

  // From the foot of the window up: the hint, the prompt, the strip, the word.
  const promptAt = rows - 2
  const bandAt = promptAt - stripRowsOf(scene)
  const word = doing[Math.floor(ms / WORD_MS) % doing.length]
  const hint: Span[] = [{ text: ms < HINT_MS ? `${scene}, ${fall}: any key ends it` : '' }]
  // A line that stands is in the grey that reads better on its ground. The hint that goes is the fainter.
  const standing = isDark ? 0 : 1
  const said: { y: number; spans: Span[]; ink: number }[] = [
    ...(lines?.head ?? []).map((text, y) => ({ y, spans: [{ text }], ink: standing })),
    { y: bandAt - 1, spans: [{ text: word === undefined ? '' : `* ${word}\u2026` }], ink: 0 },
    { y: promptAt, spans: [{ text: '>' }], ink: 0 },
    { y: rows - 1, spans: lines ? (lines.foot ?? []) : hint, ink: lines?.foot ? standing : 1 },
  ]
  const texts = said.map(({ y, spans, ink }) => ({
    y,
    ink,
    letters: spans.flatMap(({ text, isBold = false }) => [...text].map(glyph => ({ glyph, isBold }))),
  }))
  /** The strip has its rows to itself, and a text a blank after it. */
  const isOpen = ({ x, y }: Cell) =>
    !(y >= bandAt && y < promptAt) && !texts.some(text => text.y === y && text.letters.length > 0 && x <= text.letters.length)

  const bandInk = backdrop.inks.length
  const textInk = bandInk + band.inks.length
  // In the middle of the rows that the backdrop has to itself.
  const box = lines?.box && boxOf(lines.box, columns, bandAt - 1, textInk + TEXT_INKS.length)
  const cells: Cell[] = [
    ...backdrop.cells.filter(cell => isOpen(cell) && !box?.isNear(cell)),
    ...(box?.cells ?? []),
    ...band.cells.map(cell => ({ ...cell, y: cell.y + bandAt, ink: cell.ink + bandInk })),
    ...texts.flatMap(({ y, letters, ink }) => letters.map((letter, x) => ({ ...letter, x, y, ink: textInk + ink }))),
    // A blank at the end of each row that has nothing there, so that every row is whole.
    ...Array.from({ length: rows }, (_, y) => ({ x: columns - 1, y, glyph: ' ', ink: 0 })),
  ]

  return painted(cells, [...backdrop.inks, ...band.inks, ...TEXT_INKS, ...BOX_INKS[isDark ? 'dark' : 'light']], columns, rows, depth)
}

/** Whether there is a terminal to draw on. Where there is none, it says so for the command of this name. */
export function hasTerminal(command: string): boolean {
  if (process.stdin.isTTY && process.stdout.isTTY) {
    return true
  }
  process.stderr.write(`clint: ${command} needs a terminal to draw on.\n`)

  return false
}

/** Plays a scene until a key or a signal ends it. Returns the exit code. */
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

  return hasTerminal('play') ? show({ first: { scene, fall }, typed: () => undefined }) : 1
}

/** What `show` is given. */
export type Show = {
  /** What plays first. */
  first: Playing
  /** The keys typed, with what is playing: it says what plays next, or nothing, which ends it. */
  typed: (keys: string, now: Playing) => Playing | undefined
  /** The lines that stand. */
  linesOf?: (now: Playing, window: { columns: number; rows: number }) => Lines
  /** What the terminal said of itself, where it was asked already and is in raw mode. */
  probed?: Probed
  /** With no key in this long, it ends by itself. A first key takes the limit away. */
  limitMs?: number
  /** A key that comes sooner than this was typed before the first frame could be seen. It ends this, and goes to `early`. */
  unseenMs?: number
  early?: (keys: Buffer) => void
}

/**
 * Shows a scene on the terminal's other screen until a key or a signal ends it, and leaves the
 * terminal as it was. Returns the exit code: 0 for a key, and for the limit.
 */
export async function show({ first, typed, linesOf, probed: known, limitMs, unseenMs = 0, early }: Show): Promise<number> {
  const { env, stdin, stdout } = process
  const { promise: ending, resolve: end } = Promise.withResolvers<number>()
  const signals = ['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGQUIT'] as const
  // These stay once it has ended: a second signal on the way out, as when a window closes, then
  // finds a listener and not the default, which would end the process with no exit code.
  for (const signal of signals) {
    process.on(signal, () => end(128 + os.signals[signal]))
  }
  // A window that closed takes the terminal with it. Made now, since making this stream blocks once it is gone.
  void process.stderr
  // That is a hang-up, whether the signal is first to say so or a write that fails. These two
  // stay to the end: what is written on the way out fails on such a terminal too.
  const gone = () => end(128 + os.signals.SIGHUP)
  stdout.on('error', gone)
  stdin.on('error', gone)
  if (!known) {
    stdin.setRawMode(true)
  }
  const probed = known ?? (await probe(stdin, stdout, PROBE_MS))

  let now = first
  let since = performance.now()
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
      const lines = linesOf?.(now, { columns, rows })
      frame = frameOf({ ...now, columns, rows, ms: performance.now() - since, ...look, ...(lines ? { lines } : {}) })
    } catch (error) {
      // Most likely a scene that is still being written.
      failure = error
      end(1)

      return
    }
    try {
      stdout.write(`\x1b[?2026h${frame.map((row, y) => `\x1b[${y + 1}H${row}`).join('')}\x1b[?2026l`)
    } catch {
      gone()
    }
  }
  const limit = limitMs === undefined ? undefined : setTimeout(() => end(0), limitMs)
  let isOver = false
  const seenAt = performance.now() + unseenMs
  const heard = withoutLate(probed, bytes => {
    // A key that was held for a moment, as the start of an answer, may come after the end.
    if (isOver) {
      return
    }
    clearTimeout(limit)
    if (performance.now() < seenAt) {
      early?.(bytes)
      end(0)

      return
    }
    const next = typed(bytes.toString('latin1'), now)
    if (next === undefined) {
      end(0)

      return
    }
    // Each scene starts from its own beginning.
    if (next.scene !== now.scene) {
      since = performance.now()
    }
    now = next
    draw()
  })
  // The other screen, with the cursor out of sight.
  stdout.write('\x1b[?1049h\x1b[?25l')
  heard(probed.typed)
  stdin.on('data', heard)
  stdin.resume()
  draw()
  const frames = setInterval(draw, FRAME_MS)
  stdout.on('resize', draw)

  const code = await ending
  isOver = true
  clearInterval(frames)
  clearTimeout(limit)
  stdout.off('resize', draw)
  stdin.off('data', heard)
  try {
    // Cleared before it goes back: a terminal with no other screen, as GNU screen comes, drew it all on its only one.
    stdout.write('\x1b[0m\x1b[2J\x1b[H\x1b[?25h\x1b[?1049l')
    stdin.setRawMode(false)
  } catch {
    // The terminal is gone, and there is nothing to put back.
  }
  stdin.pause()
  if (failure !== undefined) {
    process.stderr.write(`clint: ${now.scene} could not be drawn: ${failure instanceof Error ? failure.stack : String(failure)}\n`)
  }

  return code
}
