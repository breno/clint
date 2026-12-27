import { noise } from '../../lib/cells.ts'

const SEED = 0x51a5
/** The rows of the strip, which the water fills from below. */
const ROWS = 2
/** Something touches the water once in this many seconds, and a ring spreads from it. */
const RING_S = 17
const RING_LASTS_S = 6

/** The water from its depths up to its edge, the brightest, and then what it gives back of three lights over it. */
export const WATER_INKS = ['#2a6470', '#33857a', '#5aa67c', '#93d0b0', '#8fd9a8', '#7fb0dc', '#a692da'] as const
const [EDGE, LIGHT] = [3, 4]

/** A cell of water is a braille letter: eight dots, two across and four down, each of these bits one of them. */
const BRAILLE = 0x2800
const DOTS = [[0x01, 0x08], [0x02, 0x10], [0x04, 0x20], [0x40, 0x80]] as const
const DOTS_WIDE = 2
const DOTS_TALL = 4
/** Ordered dithering: a dot shows where the water is thicker than its place in this square, in sixteenths. */
const SQUARE = [[0, 8, 2, 10], [12, 4, 14, 6], [3, 11, 1, 9], [15, 7, 13, 5]] as const

/** The row of dots the water comes up to at a dot's column: two swells that pass through each other, and a ring. */
function edgeAt(dot: number, seconds: number): number {
  return 3.6 - 1.1 * Math.sin(dot * 0.16 - seconds * 0.55) - 0.7 * Math.sin(dot * 0.07 + seconds * 0.35)
}

/** A ring spreading from where something touched the water: how strongly it shows at a dot's column, 0 to 1. */
function ringAt(dot: number, columns: number, seconds: number): number {
  const lap = Math.floor(seconds / RING_S)
  const age = seconds - lap * RING_S
  const away = Math.abs(dot - noise(SEED, lap, 7) * columns * DOTS_WIDE) - age * 5

  return age < RING_LASTS_S && Math.abs(away) < 3 ? (1 - age / RING_LASTS_S) * (1 - Math.abs(away) / 3) : 0
}

/** How thick the water is at a dot this far under its edge, 0 to 1: a bright skin, and ripples that slant through the depth. */
function thicknessAt(dot: number, under: number, seconds: number): number {
  if (under < 1) {
    return 1
  }

  return 0.4 + 0.34 * Math.sin(dot * 0.23 + under * 0.8 - seconds * 0.8) + 0.16 * Math.sin(dot * 0.08 + seconds * 0.5)
}

/** Which of the three lights over the water it gives back in a column, if any: thinner toward the edge of each. */
function lightAt(x: number, columns: number, seconds: number): number | undefined {
  for (let light = 0; light < 3; light++) {
    const span = columns + 30
    const middle = ((noise(SEED, light, 8) * span + seconds * (0.5 + 0.2 * light)) % span) - 15
    const reach = 5 + 3 * Math.sin(seconds * 0.23 + light * 2)
    if (1 - Math.abs(x - middle) / reach > (SQUARE[1][x & 3] ?? 0) / 16) {
      return light
    }
  }

  return undefined
}

/** How much of the upper row the water fills at a column, from none, 0, to all of it, 1. */
export function heightAt(x: number, seconds: number): number {
  return Math.max(0, Math.min(1, 1 - edgeAt(x * DOTS_WIDE, seconds) / DOTS_TALL))
}

/** The water in one column of the strip: a letter and its ink for the upper row and for the lower, or nothing where it has no dot. */
export function waterAt(x: number, columns: number, seconds: number): ({ glyph: string; ink: number } | undefined)[] {
  const letters: [number, number] = [0, 0]
  let isRing = false
  for (const across of [0, 1] as const) {
    const dot = x * DOTS_WIDE + across
    const ring = ringAt(dot, columns, seconds)
    isRing ||= ring > 0.25
    const edge = Math.floor(edgeAt(dot, seconds) - 2 * ring)
    for (let down = Math.max(0, edge); down < ROWS * DOTS_TALL; down++) {
      if (thicknessAt(dot, down - edge, seconds) + ring > ((SQUARE[down & 3]?.[dot & 3] ?? 0) + 0.5) / 16) {
        letters[down < DOTS_TALL ? 0 : 1] |= DOTS[down % DOTS_TALL]?.[across] ?? 0
      }
    }
  }
  const light = lightAt(x, columns, seconds)
  const depth = 0.9 + 0.8 * Math.sin(x * 0.09 - seconds * 0.13) + 0.5 * Math.sin(x * 0.05 + seconds * 0.09)
  const ink = light === undefined ? Math.max(0, Math.min(2, Math.floor(depth))) : LIGHT + light

  return letters.map((letter, row) => {
    const isEdge = isRing || (row === 0 && light === undefined)

    return letter === 0 ? undefined : { glyph: String.fromCharCode(BRAILLE + letter), ink: isEdge ? EDGE : ink }
  })
}
