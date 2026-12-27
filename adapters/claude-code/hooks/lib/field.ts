import type { ClientElements, ClientSurface, RenderElement } from 'claude-code'

import type { Cell } from './cells'
import { eased } from './work.ts'

/** What every moving scene keeps: how long it has run, how far a turn has lifted it, and how to stop its clock. */
export type Running = { ms: number; lift: number; isWorking: boolean; stop: () => void }

/** The most cells whose letters alone still fit in one drawing. */
export const MOST_CELLS = 60_000
/** Under the 100,000 characters at which a drawing is unmounted. */
const MOST_CHARACTERS = 90_000
/** What a row takes beside its letters, and a run of cells of one color, once serialized. */
const ROW_CHARACTERS = 80
const RUN_CHARACTERS = 70

/**
 * How long the scene has run, in milliseconds, and its lift. It stands still while nobody looks.
 *
 * Counted in frames, not read off a clock: a computer that slept does not make it jump.
 */
export function running(surface: ClientSurface<Running>, frameMs: number, isWorking = false): Running {
  if (surface.state) {
    // Its clock reads it off here: this call may be for a turn that just began or ended.
    surface.state.isWorking = isWorking

    return surface.state
  }
  const fresh: Running = { ms: 0, lift: 0, isWorking, stop: () => {} }
  fresh.stop = surface.every(frameMs, () => {
    // Timers run on with the window in the background: the scene rests there.
    if (surface.isWindowFocused && !surface.isMotionReduced) {
      fresh.ms += frameMs
      fresh.lift = eased(fresh.lift, fresh.isWorking, frameMs)
      surface.setState(fresh)
    }
  })
  surface.setState(fresh)

  return fresh
}

/** The cells of each row from left to right, one to a cell: the highest ink. */
export function rowsOf(cells: Cell[], columns: number, rows: number): Cell[][] {
  const byRow: Cell[][] = Array.from({ length: rows }, () => [])
  for (const cell of cells) {
    if (cell.x >= 0 && cell.x < columns && cell.y >= 0) {
      byRow[cell.y]?.push(cell)
    }
  }

  return byRow.map(row =>
    row
      .sort((a, b) => a.x - b.x || a.ink - b.ink)
      .filter((cell, index) => row[index + 1]?.x !== cell.x),
  )
}

/** About what the drawing comes to once serialized: its letters, and what its colors add. */
function sizeOf(byRow: Cell[][]): { letters: number; colors: number } {
  let letters = byRow.length * ROW_CHARACTERS
  let colors = 0
  for (const row of byRow) {
    letters += (row.at(-1)?.x ?? 0) + 1
    // As `draw` has it: neighbors of one ink are one run.
    colors += row.filter(({ ink }, index) => ink > 0 && ink !== row[index - 1]?.ink).length * RUN_CHARACTERS
  }

  return { letters, colors }
}

/**
 * The rows of a fall of `count` pieces, thinned until they fit one drawing:
 * a very large window gets a thinner fall, not none.
 */
export function fit(
  columns: number,
  rows: number,
  count: number,
  cellsOf: (count: number) => Cell[],
): Cell[][] {
  while (true) {
    const byRow = rowsOf(cellsOf(count), columns, rows)
    const { letters, colors } = sizeOf(byRow)
    if (count <= 0 || letters + colors <= MOST_CHARACTERS) {
      return byRow
    }
    // By the share its colors are over, so that a fall on its way up stops at the most that fits.
    const share = (MOST_CHARACTERS - letters) / colors
    count = Math.floor(count * Math.min(0.99, Math.max(0.5, share)))
  }
}

/**
 * One text to a row. The first ink colors the row; each other ink colors its
 * own cells, and neighbors of one ink share a run with the blanks between them.
 */
export function draw(
  elements: ClientElements,
  byRow: Cell[][],
  inks: readonly string[],
): RenderElement {
  const { Box, Text } = elements

  return Box({
    flexDirection: 'column',
    children: byRow.map(row => {
      const children: (string | RenderElement)[] = []
      let plain = ''
      let run: { ink: number; isBold: boolean; text: string } | undefined
      let at = 0
      const settle = () => {
        if (run) {
          children.push(
            Text({
              color: inks[run.ink],
              ...(run.isBold ? { bold: true } : {}),
              children: run.text,
            }),
          )
          run = undefined
        }
      }
      for (const { x, glyph, ink, isBold = false } of row) {
        const gap = ' '.repeat(x - at)
        at = x + 1
        if (run && run.ink === ink && run.isBold === isBold) {
          run.text += gap + glyph
          continue
        }
        settle()
        if (ink === 0) {
          plain += gap + glyph
          continue
        }
        if (plain || gap) {
          children.push(plain + gap)
          plain = ''
        }
        run = { ink, isBold, text: glyph }
      }
      settle()
      if (plain || children.length === 0) {
        children.push(plain || ' ')
      }

      return Text({ color: inks[0], wrap: 'truncate', children })
    }),
  })
}
