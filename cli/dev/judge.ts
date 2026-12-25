import { backdropOf } from '../../adapters/claude-code/hooks/lib/showing.ts'
import type { Showing } from '../../adapters/claude-code/hooks/lib/showing.ts'
import type { Capture, Glass } from './screen.ts'

/**
 * Holds a screen against what the program shows by itself. A program may change
 * its own screen (a spinner, a clock), so it is looked at alone several times
 * over, and a cell counts as the program's own when it holds anything the
 * program was seen to put there. A cell that never changed must be just that.
 */

/** Every cell a program was seen to show in each place, and the size of the screen. */
export type Own = { columns: number; rows: number; seen: Glass[][]; cursors: Set<string>; moving: number }

/** One cell that is not as the program shows it. */
export type Odd = { x: number; y: number; is: Glass; was: Glass[] }

export type Verdict = {
  /** How many cells were looked at. */
  compared: number
  /** Every cell that is not the program's own. */
  odd: Odd[]
  /** Those that are the scene's, where the scene may draw. */
  drops: Odd[]
  /** Those that are not the scene's, or not in a cell the program left blank. */
  strays: Odd[]
  /** Drops with something written on them or within two cells of them on their row. */
  touching: Odd[]
}

/** How many blank cells the scene keeps between itself and anything written. */
const MARGIN = 2

const isSame = (one: Glass, other: Glass): boolean =>
  one.glyph === other.glyph &&
  one.ink === other.ink &&
  one.ground === other.ground &&
  one.style === other.style &&
  one.width === other.width

const isBlank = ({ glyph, width, style }: Glass): boolean =>
  (glyph === '' || glyph === ' ') && width === 1 && !/[uvs]/.test(style)

/** What a program shows by itself, from looking at it several times. */
export function ownOf(captures: Capture[]): Own {
  const [first] = captures
  if (!first) {
    throw new Error('nothing to hold a screen against')
  }
  const seen: Glass[][] = first.cells.map(() => [])
  for (const { cells } of captures) {
    cells.forEach((cell, at) => {
      const there = seen[at] as Glass[]
      if (!there.some(other => isSame(cell, other))) {
        there.push(cell)
      }
    })
  }

  return {
    columns: first.columns,
    rows: first.rows,
    seen,
    cursors: new Set(captures.map(({ cursor }) => cursor)),
    moving: seen.filter(there => there.length > 1).length,
  }
}

/** Every glyph a scene draws, with each color it draws it in, read off the scene itself over ten minutes. */
export function marksOf(showing: Showing, columns: number, rows: number): Set<string> {
  const { scene, fall } = showing
  const marks = new Set<string>()
  if (scene === 'off') {
    return marks
  }
  for (let ms = 0; ms < 600_000; ms += 700) {
    const { cells, inks } = backdropOf({ scene, fall }, columns, rows, ms, true)
    for (const { glyph, ink } of cells) {
      marks.add(`${glyph} ${inks[ink]}`)
    }
  }

  return marks
}

/** Sorts the cells of a screen: the program's own, the scene's, and what should not be there. */
export function judge(own: Own, capture: Capture, marks: Set<string>): Verdict {
  const { columns, seen } = own
  const isWritten = (x: number, y: number): boolean =>
    x >= 0 && x < columns && (seen[y * columns + x] ?? []).some(cell => !isBlank(cell))
  const verdict: Verdict = { compared: capture.cells.length, odd: [], drops: [], strays: [], touching: [] }
  capture.cells.forEach((is, at) => {
    const was = seen[at] ?? []
    if (was.some(cell => isSame(is, cell))) {
      return
    }
    const [x, y] = [at % columns, Math.floor(at / columns)]
    const odd = { x, y, is, was }
    verdict.odd.push(odd)
    // A drop changes a cell's character and its color. The ground under it stays the program's.
    const isScene = marks.has(`${is.glyph} ${is.ink}`) && was.some(cell => cell.ground === is.ground)
    if (!isScene || isWritten(x, y)) {
      verdict.strays.push(odd)

      return
    }
    verdict.drops.push(odd)
    for (let beside = -MARGIN; beside <= MARGIN; beside++) {
      if (isWritten(x + beside, y)) {
        verdict.touching.push(odd)

        return
      }
    }
  })

  return verdict
}

/** Where the drops are and what they are, to tell one moment's from another's. */
export function placesOf({ drops }: Verdict): string {
  return drops.map(({ x, y, is }) => `${x},${y}${is.glyph}`).join(' ')
}
