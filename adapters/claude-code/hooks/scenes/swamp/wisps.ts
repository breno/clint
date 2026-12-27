import { TICK_MS, noise, oneTo } from '../../lib/cells.ts'
import type { Cell } from '../../lib/cells.ts'

const SEED = 0x51a3

/** One light in this many is a will-o'-the-wisp; the rest are fireflies. */
const LIGHTS_A_WISP = 4
/** A wisp lives this many ticks at the least, and at the most twice as long; a firefly half that. */
const LIFE_TICKS = 150
/** The share of its life that a wisp, and a firefly, is lit. In the dark it moves elsewhere. */
const WISP_LIT = 0.75
const FIREFLY_LIT = 0.4
/** The wisps keep low, over the water: between these shares of the window's height, counted from its head. */
const WISPS_FROM = 0.55
const WISPS_TO = 0.9
/** One wisp in this many swells to a round light; the others stay a bullet. */
const WISPS_A_ROUND = 3
/** How far behind a wisp each speck of its tail is, in ticks. */
const TAIL_TICKS = [22, 38, 56] as const

/** The colors of the wisps: corpse-light green, cold blue, violet and bone; and last the fireflies' amber. */
const HUES = {
  dark: [
    ['#2a4a3a', '#4d8767', '#b6f0c6'],
    ['#27405e', '#4b79a8', '#b2daff'],
    ['#40355e', '#7a68a8', '#d3c3ff'],
    ['#45433b', '#88867a', '#eeeada'],
    ['#3f3a22', '#7d6a28', '#d8b548'],
  ],
  light: [
    ['#cde2d5', '#82b697', '#479570'],
    ['#ccdbec', '#84a7cc', '#4482bc'],
    ['#dcd4ea', '#a797cc', '#7f63bf'],
    ['#dedbd2', '#b0ab9c', '#8d8672'],
    ['#e6dfc6', '#c4a950', '#8f6d08'],
  ],
} as const
const AMBER = 4

/** Every hue faint, then every hue half lit, then every hue bright, so that the brighter of two lights shows. */
const byGlow = (hues: readonly (readonly [string, string, string])[]): string[] =>
  ([0, 1, 2] as const).flatMap(glow => hues.map(hue => hue[glow]))
export const WISP_INKS = { dark: byGlow(HUES.dark), light: byGlow(HUES.light) } as const
const inkOf = (hue: number, glow: 0 | 1 | 2) => glow * HUES.dark.length + hue

/** How many lights there are in a window when `amount` of its share is. */
export const lightsIn = oneTo(34)

/** Which of its lives a light is in, how far it is through being lit, past 1 in the dark, and for how many ticks it has been. */
function lifeOf(index: number, tick: number, least: number, litShare: number): { lap: number; lit: number; since: number } {
  const life = least * (1 + noise(SEED, index))
  const age = noise(SEED, index, 1) + tick / life
  const lap = Math.floor(age)

  return { lap, lit: (age - lap) / litShare, since: (age - lap) * life }
}

/** A firefly, into `cells`: a warm speck that comes up, wanders a cell or two and fades. */
function firefly(cells: Cell[], columns: number, rows: number, tick: number, index: number): void {
  const { lap, lit } = lifeOf(index, tick, LIFE_TICKS / 2, FIREFLY_LIT)
  if (lit >= 1) {
    return
  }
  const glow = Math.sin(lit * Math.PI)
  const x = noise(SEED, index, 2 + lap) * columns + 3 * Math.sin(tick * 0.05 + index)
  const y = noise(SEED ^ 1, index, 2 + lap) * rows + 0.9 * Math.sin(tick * 0.037 + index * 2)

  cells.push({ x: Math.floor(x), y: Math.floor(y), glyph: '\u00b7', ink: inkOf(AMBER, glow > 0.8 ? 2 : glow > 0.4 ? 1 : 0) })
}

/**
 * A will-o'-the-wisp, into `cells`: a pale light in a halo, that swells as it comes, wanders
 * off to one side with a few specks behind it, and fades.
 */
function wisp(cells: Cell[], columns: number, rows: number, tick: number, index: number): void {
  const { lap, lit, since } = lifeOf(index, tick, LIFE_TICKS, WISP_LIT)
  if (lit >= 1) {
    return
  }
  const hue = Math.floor(noise(SEED ^ 2, index, lap) * AMBER)
  const way = noise(SEED ^ 3, index, lap) < 0.5 ? -1 : 1
  const isRound = noise(SEED ^ 4, index, lap) < 1 / WISPS_A_ROUND
  const from = noise(SEED, index, 2 + lap) * columns
  const level = (WISPS_FROM + (WISPS_TO - WISPS_FROM) * noise(SEED ^ 1, index, 2 + lap)) * rows
  /** Where it was this many ticks after it came. */
  const at = (then: number) => ({
    x: Math.floor(from + way * (then * 0.07 + 2.5 * Math.sin(then * 0.04 + index))),
    y: Math.floor(level + 1.3 * Math.sin(then * 0.045 + index * 2)),
  })
  const glow = Math.sin(lit * Math.PI)
  const { x, y } = at(since)
  const speck = (dx: number, dy: number, near: 0 | 1) =>
    cells.push({ x: x + dx, y: y + dy, glyph: '\u00b7', ink: inkOf(hue, near) })
  const size = glow > 0.7 ? 2 : glow > 0.3 ? 1 : 0
  if (size > 0) {
    for (const ago of TAIL_TICKS) {
      cells.push({ ...at(since - ago), glyph: '\u00b7', ink: inkOf(hue, 0) })
    }
    speck(-1, 0, size === 2 ? 1 : 0)
    speck(1, 0, size === 2 ? 1 : 0)
  }
  if (size === 2) {
    speck(-2, 0, 0)
    speck(2, 0, 0)
    speck(0, -1, 0)
    speck(0, 1, 0)
  }
  cells.push({ x, y, glyph: size === 2 && isRound ? '\u25cf' : size > 0 ? '\u2022' : '\u00b7', ink: inkOf(hue, size) })
}

/**
 * Those of `count` lights that are lit after `ms`: will-o'-the-wisps, and
 * fireflies among them. Each comes and goes in a time of its own, so the
 * window never blinks as one.
 */
export function lights(columns: number, rows: number, ms: number, count: number): Cell[] {
  const tick = ms / TICK_MS
  const cells: Cell[] = []
  for (let index = 0; index < count; index++) {
    const light = index % LIGHTS_A_WISP === 0 ? wisp : firefly
    light(cells, columns, rows, tick, index)
  }

  return cells
}
