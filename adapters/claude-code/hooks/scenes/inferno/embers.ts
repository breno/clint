import { TICK_MS, noise, oneTo } from '../../lib/cells.ts'
import type { Cell } from '../../lib/cells.ts'

const SEED = 0xe3b3

/** Small to large: a large ember is hotter, and rises faster. */
const EMBERS = [
  { speed: 0.1, sway: 0.8 },
  { speed: 0.17, sway: 1.6 },
  { speed: 0.28, sway: 2.6 },
] as const
/** A speck drawn low, middle or high in its cell rises three steps a row. */
const SPECKS = ".\u00b7'"
const LARGE = '\u2022'
/** An ember goes out at a height of its own, no lower than this share of the window. */
const LOWEST = 0.35
/** How often one dims for a moment. */
const FLICKER = 0.18

/** Ash, then an ember from nearly out to its hottest, for a dark and for a light theme. */
export const EMBER_INKS = {
  dark: ['#4a3a38', '#7a3b26', '#c4551f', '#ffb347'],
  light: ['#d9cfcb', '#d6a893', '#c8643a', '#b23c0e'],
} as const

/** How many embers there are in a window when `amount` of its share is. */
export const embersIn = oneTo(30)

/**
 * `count` embers after `ms`, inked 3 (hot) to 0 (ash). Each rises from the foot
 * of the window, cools as it goes and is out before the top, so the top of the
 * window is the emptiest and the greyest.
 */
export function embers(columns: number, rows: number, ms: number, count: number): Cell[] {
  const tick = ms / TICK_MS
  const cells: Cell[] = []
  for (let index = 0; index < count; index++) {
    const roll = noise(SEED, index)
    const size = roll < 0.45 ? 0 : roll < 0.8 ? 1 : 2
    const { speed, sway } = EMBERS[size]
    const climb = noise(SEED, index, 1) * rows + tick * speed
    // Each time up the window it takes another column.
    const lap = Math.floor(climb / rows)
    const up = climb - lap * rows
    const top = rows * (LOWEST + (1 - LOWEST) * noise(SEED ^ 1, index, lap))
    if (up >= top) {
      continue
    }
    const heat = 1 - up / top
    const isHot = size === 2 && heat > 0.55
    const ink = size === 2 && heat > 0.8 ? 3 : heat > 0.55 ? 2 : heat > 0.25 ? 1 : 0
    const isDim = noise(SEED ^ 2, index, Math.floor(tick / 3)) < FLICKER
    cells.push({
      x: Math.floor(noise(SEED, index, 2 + lap) * columns + sway * Math.sin(tick * 0.07 + index)),
      y: rows - 1 - Math.floor(up),
      glyph: isHot ? LARGE : SPECKS.charAt(Math.floor((up % 1) * 3)),
      ink: Math.max(0, ink - (isDim ? 1 : 0)),
    })
  }

  return cells
}
