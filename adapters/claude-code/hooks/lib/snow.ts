import { noise } from './cells.ts'
import type { Cell } from './cells.ts'

const SEED = 0x51f15e
/** One flake to this many cells of the window, at a share of 1. */
export const CELLS_A_FLAKE = 34

/** Far to near: the far flakes are small, dim and slow. */
const LAYERS = [
  { speed: 0.12, sway: 0.6 },
  { speed: 0.2, sway: 1.2 },
  { speed: 0.32, sway: 2 },
] as const
/** A speck drawn high, middle or low in its cell falls three steps a row. */
const SPECKS = "'\u00b7."
const NEAR_FLAKES = ['*', '\u2745', '\u2746', '\u273b']

/**
 * `count` flakes at `tick`, inked 0 (far) to 2 (near).
 *
 * A pure function of size and tick, so a resize or a dropped frame cannot put it out of step.
 */
export function snowfall(
  columns: number,
  rows: number,
  tick: number,
  count: number,
): Cell[] {
  const flakes: Cell[] = []
  for (let index = 0; index < count; index++) {
    const roll = noise(SEED, index)
    const layer = roll < 0.45 ? 0 : roll < 0.8 ? 1 : 2
    const { speed, sway } = LAYERS[layer] ?? LAYERS[0]
    const fall = noise(SEED, index, 1) * rows + tick * speed
    // Each time down the window it takes another column.
    const lap = Math.floor(fall / rows)
    const y = fall - lap * rows
    const x =
      noise(SEED, index, 2 + lap) * columns +
      sway * Math.sin(tick * 0.09 + index)
    const glyph =
      layer < 2
        ? SPECKS.charAt(Math.floor((y % 1) * 3))
        : (NEAR_FLAKES[index % NEAR_FLAKES.length] ?? '*')
    flakes.push({ x: Math.floor(x), y: Math.floor(y), glyph, ink: layer })
  }

  return flakes
}
