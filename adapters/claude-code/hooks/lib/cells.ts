/**
 * What every scene is drawn from. Nothing under `lib/` and `scenes/` but
 * `field.ts` knows which program draws it, so each host's adapter shares these
 * files. They name each other with the `.ts` on, so that Node runs them as
 * they are.
 */

/** One painted cell. Ink 0 takes its row's color; where two share a cell, the higher ink wins. */
export type Cell = {
  x: number
  y: number
  glyph: string
  ink: number
  isBold?: boolean
}

/** The unit the speed of every fall is in. */
export const TICK_MS = 80

/** A number in [0, 1) that depends only on the three given. */
export function noise(seed: number, first: number, second = 0): number {
  let hash =
    seed ^ Math.imul(first + 1, 0x9e3779b1) ^ Math.imul(second + 1, 0x85ebca6b)
  hash = Math.imul(hash ^ (hash >>> 16), 0x7feb352d)
  hash = Math.imul(hash ^ (hash >>> 15), 0x846ca68b)

  return ((hash ^ (hash >>> 16)) >>> 0) / 4294967296
}
