import { TICK_MS, noise, oneTo } from '../../lib/cells.ts'
import type { Cell } from '../../lib/cells.ts'

const SEED = 0x101c0d
/**
 * Katakana and digits. The katakana are the half-width ones, one column each:
 * the usual ones take two.
 */
const GLYPHS = '\uff66\uff71\uff72\uff73\uff74\uff75\uff76\uff77\uff78\uff79\uff7a\uff7b\uff7c\uff7d\uff7e\uff80\uff82\uff83\uff85\uff86\uff87\uff88\uff8a\uff8b\uff8e\uff8f\uff90\uff91\uff92\uff93\uff94\uff97\uff98\uff99\uff9c\uff9d0123456789'
/** A trail is this many cells long at the least, and at the most twice as long. */
const SHORTEST = 7
/** The rows a tick that the slowest trail falls, and how many times as fast the fastest does. */
const SLOWEST = 0.3
const FASTEST = 2.6
/** How many ticks a glyph stands before another takes its place. */
const TURN_TICKS = 6

/** The end of a trail to its head, for a dark and for a light theme. */
export const GLYPH_INKS = {
  dark: ['#0d4a22', '#14752f', '#25b84a', '#6dff8f', '#e6ffec'],
  light: ['#cfe6d5', '#93c9a3', '#4fa56a', '#1c7f3c', '#07491d'],
} as const
const HEAD = 4

/** The ink of a cell this share of the way from the head of a trail to its end. */
function inkAt(share: number): number {
  return share === 0 ? HEAD : share < 0.2 ? 3 : share < 0.5 ? 2 : share < 0.8 ? 1 : 0
}

/** How many trails there are in a window when `amount` of its share is. */
export const trailsIn = oneTo(36)

/**
 * `count` trails of glyphs after `ms`, each falling down a column behind a
 * bright head. A glyph stands where it is while a trail goes by, and now and
 * then turns into another.
 */
export function glyphs(columns: number, rows: number, ms: number, count: number): Cell[] {
  const tick = ms / TICK_MS
  const cells: Cell[] = []
  for (let index = 0; index < count; index++) {
    const length = Math.round(SHORTEST * (1 + noise(SEED, index)))
    // It falls its own length past the foot of the window, so its end leaves too.
    const span = rows + length
    const speed = SLOWEST * (1 + (FASTEST - 1) * noise(SEED, index, 2))
    const fall = noise(SEED, index, 1) * span + tick * speed
    // Each time down the window it takes another column.
    const lap = Math.floor(fall / span)
    const x = Math.floor(noise(SEED ^ 1, index, lap) * columns)
    const head = Math.floor(fall - lap * span)
    for (let above = Math.max(0, head - rows + 1); above < length && above <= head; above++) {
      const y = head - above
      const turn = Math.floor(tick / TURN_TICKS + noise(SEED ^ 2, x, y))
      const glyph = GLYPHS.charAt(Math.floor(noise(SEED ^ turn, x, y) * GLYPHS.length))
      cells.push({ x, y, glyph, ink: inkAt(above / length) })
    }
  }

  return cells
}
