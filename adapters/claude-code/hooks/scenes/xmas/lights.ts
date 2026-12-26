import type { Cell } from '../../lib/cells.ts'

export const LIGHTS_FRAME_MS = 400
/** The wire, and under it the bulbs. */
export const LIGHTS_ROWS = 2

/** One sag of the wire, high to low and back. The bulb hangs from its lowest point. */
const SAG = '\u23ba\u23bb\u23bc\u23bd\u23bc\u23bb'
const LOWEST = 3
const BULB = '\u25cf'
const WIRE = '#3f7d4a'

/** Each color from glowing to nearly out. */
const BULBS = [
  ['#ff4b4b', '#c23a3a', '#7a2c2c'],
  ['#ffd24a', '#c49d35', '#786224'],
  ['#4be36b', '#36a34d', '#256634'],
  ['#5aa9ff', '#417bbb', '#2b4d74'],
  ['#ff7ad9', '#bd5aa1', '#743a63'],
] as const
const SHADES = 3

/** The wire, which is also the row's own color, then each bulb glowing to nearly out. */
export const LIGHTS_INKS: readonly string[] = [WIRE, ...BULBS.flat()]

/** 0 is glowing, 2 nearly out. Every bulb keeps its own slow time, so the strand never flashes as one. */
export function shadeOf(bulb: number, tick: number): 0 | 1 | 2 {
  const speed = 0.45 + ((bulb * 7) % 5) * 0.09
  const glow = Math.sin(tick * speed + bulb * 2.4)

  return glow > -0.1 ? 0 : glow > -0.7 ? 1 : 2
}

/**
 * A strand of lights across `columns` at `tick`, inked by `LIGHTS_INKS`: the
 * wire on the first row, a bulb under each sag on the second. `isStill` holds
 * every bulb glowing.
 */
export function lights(columns: number, tick: number, isStill = false): Cell[] {
  const cells: Cell[] = []
  const sags = Math.floor(columns / SAG.length)
  for (let index = 0; index < sags; index++) {
    const shade = isStill ? 0 : shadeOf(index, tick)
    const ink = 1 + (index % BULBS.length) * SHADES + shade
    const left = index * SAG.length
    for (let at = 0; at < SAG.length; at++) {
      // A glowing bulb lights the wire it hangs from.
      const isLit = at === LOWEST && shade === 0
      cells.push({ x: left + at, y: 0, glyph: SAG.charAt(at), ink: isLit ? ink : 0 })
    }
    cells.push({ x: left + LOWEST, y: 1, glyph: BULB, ink })
  }

  return cells
}
