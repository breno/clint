import { noise } from './cells.ts'
import type { Cell } from './cells.ts'

const SEED = 0xc4a75b
/** One drop to this many cells of the window, at a share of 1. */
export const CELLS_A_DROP = 24

/** Far to near: a far drop is a speck, a near one a streak three cells long. */
const LAYERS = [
  { speed: 0.45, length: 1 },
  { speed: 0.7, length: 2 },
  { speed: 1.05, length: 3 },
] as const
/** A far drop drawn in the upper, then the lower half of its cell falls two steps a row. */
const SPECKS = '\u2575\u2577'
/** A streak from its head down: it starts and ends half way through a cell. */
const TOP = '\u2577'
const BODY = '\u2502'
const FOOT = '\u2575'

/** The static rolls down the window once in this many ticks, a row a tick. */
const STATIC_EVERY_TICKS = 375
const STATIC_SHARE = 0.22

/**
 * `count` drops at `tick`. A far drop is inked 0, a streak 1 and a near
 * streak's foot 2; the `litShare` of streaks that fall through a colored light
 * take 3 and 4 instead.
 *
 * A pure function of size and tick, so a resize or a dropped frame cannot put it out of step.
 */
export function rainfall(
  columns: number,
  rows: number,
  tick: number,
  count: number,
  litShare = 0,
): Cell[] {
  const cells: Cell[] = []
  for (let index = 0; index < count; index++) {
    const roll = noise(SEED, index)
    const layer = roll < 0.5 ? 0 : roll < 0.85 ? 1 : 2
    const { speed, length } = LAYERS[layer] ?? LAYERS[0]
    // It falls its own length past the foot of the window, so its tail leaves too.
    const span = rows + length
    const fall = noise(SEED, index, 1) * span + tick * speed
    // Each time down the window it takes another column.
    const lap = Math.floor(fall / span)
    const at = fall - lap * span
    const x = Math.floor(noise(SEED, index, 2 + lap) * columns)
    const y = Math.floor(at)
    if (layer === 0) {
      cells.push({ x, y, glyph: SPECKS.charAt(Math.floor((at % 1) * 2)), ink: 0 })
      continue
    }
    const streak = noise(SEED, index, 9) < litShare ? 3 : 1
    cells.push({ x, y, glyph: FOOT, ink: layer === 2 ? streak + 1 : streak })
    for (let above = 1; above < length; above++) {
      cells.push({
        x,
        y: y - above,
        glyph: above === length - 1 ? TOP : BODY,
        ink: streak,
      })
    }
  }

  return cells
}

/**
 * A band of static rolling down the window now and then, as on a set tuned to
 * no channel: inked 0, and at the top row at tick 0.
 */
export function staticOf(columns: number, rows: number, tick: number): Cell[] {
  const y = Math.floor(tick % STATIC_EVERY_TICKS)
  if (y >= rows) {
    return []
  }
  const frame = Math.floor(tick)
  const cells: Cell[] = []
  for (let x = 0; x < columns; x++) {
    const roll = noise(SEED ^ frame, x, y)
    if (roll < STATIC_SHARE) {
      cells.push({ x, y, glyph: roll < 0.07 ? '\u2591' : '\u00b7', ink: 0 })
    }
  }

  return cells
}
