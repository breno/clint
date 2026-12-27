/**
 * What every scene is drawn from. Each host's adapter shares the files under
 * `lib/` and `scenes/`. All in them that is one program's own is Claude
 * Code's: `field.ts`, which draws there, and the names its theme has for a
 * backdrop's colors, `themeInks` in `spec.ts`. They name each other with the
 * `.ts` on, so that Node runs them as they are.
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

/** The `count` of a backdrop that has one piece to this many cells of the window, at a share of 1. */
export function oneTo(cells: number): (columns: number, rows: number, amount: number) => number {
  return (columns, rows, amount) => Math.round(((columns * rows) / cells) * amount)
}
