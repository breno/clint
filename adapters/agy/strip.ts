import { SCENES, pick } from '../claude-code/hooks/scenes.ts'
import type { Fall } from '../claude-code/types'
import type { Cell } from '../claude-code/hooks/lib/cells.ts'
import { SNOW_INKS, stripOf, stripRowsOf } from '../claude-code/hooks/lib/showing.ts'
import type { Showing } from '../claude-code/hooks/lib/showing.ts'
import { weather } from '../claude-code/hooks/lib/weather.ts'
import { penOf } from '../../cli/ink.ts'
import type { Depth } from '../../cli/ink.ts'

/**
 * A scene as agy's status line shows it: a few lines of text, each cell in its
 * ink's color. The status line is the one place agy lets a scene draw, so
 * `winter`, which has no strip anywhere else, gets a row of its flakes here.
 */

/** What the status line is drawn for. */
export type Moment = {
  showing: Showing
  /** How wide the terminal is. */
  columns: number
  /** The time on the clock: agy runs the line anew each time, so the frame is taken from it. */
  ms: number
  isDark: boolean
  /** Whether a turn is running. The scene's word shows only then. */
  isWorking: boolean
  /** What the word is picked by, so that a line keeps its word when it redraws: the conversation. */
  conversation: string
  /** How the terminal takes color; 24-bit where nothing is said. */
  depth?: Depth
}

/** Every line ends on this: no color runs on past it, and a row with nothing on it is still sent as a row. */
const RESET = '\x1b[0m'

/** The flakes in winter's row for each column of it, when the whole of the fall's share does. */
const FLAKES_A_COLUMN = 0.5
/** They fall this many times slower than the backdrop's: a line run a few times a second still shows each one sink. */
const DRIFT_SLOW = 4

/** A turn that runs long moves on to its scene's next word this often. */
const WORD_MS = 30_000
/** A grey that reads on a dark and on a light theme. */
const WORD_INK = '#8791a3'
/** The blank columns between a strip and the word beside it. */
const GAP = 3
/** A strip gives up columns to the word only while it keeps this many: the whole sign, or a fair run of lights. */
const FEWEST_BESIDE_WORD = 40

type Strip = { cells: Cell[]; inks: readonly string[]; rows: number }

/**
 * Cells as `rows` lines of text, none wider than `columns`. Where two cells
 * share a place the higher ink wins, and a cell whose ink has no color is
 * left out. Each ink is told as the terminal takes color: with none, the
 * text is in the terminal's own.
 */
export function painted(
  cells: readonly Cell[],
  inks: readonly string[],
  columns: number,
  rows: number,
  depth: Depth = 'true',
): string[] {
  const grid: (Cell | undefined)[][] = Array.from({ length: rows }, () => [])
  for (const cell of cells) {
    const row = grid[cell.y]
    if (!row || cell.x < 0 || cell.x >= columns || inks[cell.ink] === undefined) {
      continue
    }
    const there = row[cell.x]
    if (!there || cell.ink > there.ink) {
      row[cell.x] = cell
    }
  }

  return grid.map(row => {
    let line = ''
    let style = ''
    for (let x = 0; x < row.length; x++) {
      const cell = row[x]
      if (!cell) {
        line += ' '
        continue
      }
      const pen = penOf(inks[cell.ink] ?? '', depth)
      const wanted = `\x1b[0${cell.isBold ? ';1' : ''}${pen && `;${pen}`}m`
      if (wanted !== style) {
        line += wanted
        style = wanted
      }
      line += cell.glyph
    }

    return line + RESET
  })
}

/** Winter's one row: the flakes of its backdrop, and its rain in the spells that it rains. */
function drift(fall: Fall, columns: number, ms: number, isDark: boolean): Strip {
  const count = Math.round(columns * FLAKES_A_COLUMN * SCENES.winter.amounts[fall])

  return {
    cells: weather(columns, 1, ms / DRIFT_SLOW, count, true),
    inks: isDark ? SNOW_INKS.dark : SNOW_INKS.light,
    rows: 1,
  }
}

/**
 * What the status line says at this moment: the scene's strip and, beside it
 * while a turn runs, the scene's word. Nothing for no scene, and nothing where
 * the terminal is too narrow for any of the strip.
 */
export function statusOf(moment: Moment): string {
  const { columns, ms, isDark } = moment
  const { scene, fall } = moment.showing
  if (scene === 'off') {
    return ''
  }
  const strip = (width: number): Strip =>
    scene === 'winter'
      ? drift(fall, width, ms, isDark)
      : { ...stripOf(scene, width, ms), rows: stripRowsOf(scene) }
  const word = moment.isWorking
    ? `${pick(SCENES[scene].doing, moment.conversation, Math.floor(ms / WORD_MS))}\u2026`
    : ''
  const room = columns - GAP - word.length
  if (word === '' || room < FEWEST_BESIDE_WORD) {
    const { cells, inks, rows } = strip(columns)

    return cells.length === 0 ? '' : painted(cells, inks, columns, rows, moment.depth).join('\n')
  }

  const { cells, inks, rows } = strip(room)
  // Winter's row is as wide as it is given; a sign or a wire ends where its last cell does.
  const end =
    scene === 'winter'
      ? room
      : Math.max(0, ...cells.filter(({ y }) => y === 0).map(({ x }) => x + 1))
  const letters = [...word].map((glyph, index) => ({
    x: end + GAP + index,
    y: 0,
    glyph,
    ink: inks.length,
  }))

  return painted([...cells, ...letters], [...inks, WORD_INK], columns, rows, moment.depth).join('\n')
}
