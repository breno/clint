import { noise } from '../../lib/cells.ts'
import type { Cell } from '../../lib/cells.ts'

export const COALS_FRAME_MS = 200
export const COALS_ROWS = 1

const SEED = 0xe3b4
/** Low to high: a coal is one of the first three, and one higher while it is hot. */
const COALS = '\u2581\u2582\u2583\u2584'

/** A coal from dark, which is also the row's own color, to its hottest. */
export const COAL_INKS: readonly string[] = ['#4b3431', '#7c3320', '#c4481b', '#f08a2c', '#ffcf6b']
/** The heat, of 2.5 at most, from which each ink but the dark one shows. */
const HEATS = [-0.1, 0.7, 1.4, 2.1]

/** Three slow swells out of step, so that no two stretches glow together. */
function heatOf(x: number, seconds: number): number {
  return (
    Math.sin(x * 0.23 + seconds * 0.35) +
    Math.sin(x * 0.071 - seconds * 0.22 + 2) +
    0.5 * Math.sin(x * 0.5 + seconds * 0.6)
  )
}

/** A bed of coals across `columns` after `ms`, inked by `COAL_INKS`: mostly dark, with heat moving through it. */
export function coals(columns: number, ms: number, isStill = false): Cell[] {
  const seconds = isStill ? 0 : ms / 1000

  return Array.from({ length: columns }, (_, x) => {
    const heat = heatOf(x, seconds)
    const ink = HEATS.filter(from => heat > from).length
    const height = Math.floor(noise(SEED, x) * 3) + (ink > 2 ? 1 : 0)

    return { x, y: 0, glyph: COALS.charAt(height), ink }
  })
}
