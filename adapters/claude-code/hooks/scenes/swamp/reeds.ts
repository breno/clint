import { noise } from '../../lib/cells.ts'
import type { Cell } from '../../lib/cells.ts'
import { WATER_INKS, heightAt, waterAt } from './water.ts'

export const REEDS_FRAME_MS = 200
/** The heads of the cattails, and under them the water they stand in. */
export const REEDS_ROWS = 2

const SEED = 0x51a4
/** Reeds stand in clumps this many columns wide. */
const CLUMP = 6
/** A lily pad is this wide, and rides the water. */
const PAD_WIDTH = 3
const PAD_LOW = '\u2581'
const PAD_HIGH = '\u2582'

/** Once in this long, at some moment of it, a pair of eyes comes up for a few seconds. Rare, so that it stays a surprise. */
const EYES_EVERY_MS = 180_000
const EYES_MS = 6000
/** They come up and sink through the water in this long, and blink once, half way. */
const SURFACE_MS = 600
const BLINK_MS = 400
/** A pair and a blank on each side of it. */
const EYES_WIDTH = 5
/** They look for open water in this many places, and stay down where there is none. */
const EYES_TRIES = 5

/** The water's own, then what grows in it, a cattail's head and the eyes. The first is also the row's own color. */
export const REEDS_INKS: readonly string[] = [...WATER_INKS, '#6c8f3f', '#a06f3c', '#d9c23c']
const PLANT = WATER_INKS.length
const HEAD = PLANT + 1
const EYE = PLANT + 2

/** What grows in a column: a cattail, a short reed, part of a lily pad, or nothing. */
function growing(x: number): 'cattail' | 'reed' | 'pad' | undefined {
  const clump = noise(SEED, Math.floor(x / CLUMP), 1)
  if (clump > 0.45) {
    return clump < 0.62 && x % CLUMP < PAD_WIDTH ? 'pad' : undefined
  }
  if (noise(SEED, x, 2) > 0.45) {
    return undefined
  }

  return noise(SEED, x, 3) < 0.6 ? 'cattail' : 'reed'
}

/** The eyes after `ms`, as the glyph of each and the column where their room starts. Mostly there are none. */
export function eyesAt(columns: number, ms: number): { left: number; glyph: string } | undefined {
  const lap = Math.floor(ms / EYES_EVERY_MS)
  const up = ms - lap * EYES_EVERY_MS - noise(SEED, lap, 4) * (EYES_EVERY_MS - EYES_MS)
  if (up < 0 || up >= EYES_MS) {
    return undefined
  }
  const isOpen = (from: number) =>
    from >= 0 && Array.from({ length: EYES_WIDTH }, (_, at) => growing(from + at)).every(plant => plant === undefined)
  const left = Array.from({ length: EYES_TRIES }, (_, at) =>
    Math.floor(noise(SEED ^ at, lap, 5) * (columns - EYES_WIDTH)),
  ).find(isOpen)
  if (left === undefined) {
    return undefined
  }
  const isUnder = Math.min(up, EYES_MS - up) < SURFACE_MS
  const isShut = Math.abs(up - EYES_MS / 2) < BLINK_MS / 2

  return { left, glyph: isUnder ? '.' : isShut ? '-' : 'o' }
}

/**
 * Cattails and lily pads in rippling water across `columns` after `ms`, inked
 * by `REEDS_INKS`, and now and then a pair of eyes. `isStill` holds the water,
 * with nothing in it.
 */
export function reeds(columns: number, ms: number, isStill = false): Cell[] {
  const eyes = isStill ? undefined : eyesAt(columns, ms)
  const seconds = isStill ? 0 : ms / 1000
  const cells: Cell[] = []
  for (let x = 0; x < columns; x++) {
    const plant = growing(x)
    if (plant === 'cattail') {
      cells.push({ x, y: 0, glyph: '\u257f', ink: HEAD }, { x, y: 1, glyph: '\u2502', ink: PLANT })
      continue
    }
    const [upper, lower] = waterAt(x, columns, seconds)
    if (plant === 'reed') {
      cells.push({ x, y: 0, glyph: '\u2577', ink: PLANT })
    } else if (plant === 'pad') {
      const middle = x - (x % CLUMP) + (PAD_WIDTH - 1) / 2
      cells.push({ x, y: 0, glyph: heightAt(middle, seconds) > 0.25 ? PAD_HIGH : PAD_LOW, ink: PLANT })
    } else if (upper) {
      cells.push({ x, y: 0, ...upper })
    }
    const inEyes = eyes ? x - eyes.left : -1
    if (!eyes || inEyes < 0 || inEyes >= EYES_WIDTH) {
      if (lower) {
        cells.push({ x, y: 1, ...lower })
      }
    } else if (inEyes % 2 === 1) {
      cells.push({ x, y: 1, glyph: eyes.glyph, ink: EYE })
    }
  }

  return cells
}
