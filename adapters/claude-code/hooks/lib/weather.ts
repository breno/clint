import { TICK_MS, noise } from './cells.ts'
import type { Cell } from './cells.ts'
import { CELLS_A_DROP, rainfall } from './rain.ts'
import { CELLS_A_FLAKE, snowfall } from './snow.ts'
import type { Backdrop } from './spec.ts'

const SEED = 0x3e47

/** Far to near, for a dark and for a light theme: the far flakes are the faint ones. */
export const SNOW_INKS = {
  dark: ['#4a5261', '#8791a3', '#e8ecf3'],
  light: ['#c3c9d4', '#8b94a5', '#3f4654'],
} as const

/** How long one spell of weather lasts, the turn into the next one included. */
export const SPELL_MS = 120_000
const TURN_MS = 20_000
/** One spell in this many is rain: it is winter, so the rest are snow. */
const SPELLS_A_RAIN = 3

/** Whether a spell is rain: one of each three, never the first of all. */
function isRain(spell: number): boolean {
  const group = Math.floor(spell / SPELLS_A_RAIN)
  const place =
    group === 0
      ? 1 + Math.floor(noise(SEED, group) * (SPELLS_A_RAIN - 1))
      : Math.floor(noise(SEED, group) * SPELLS_A_RAIN)

  return spell % SPELLS_A_RAIN === place
}

/** 0 is snow, 1 rain, between them sleet: a pure function of how long it has run. */
export function wetness(ms: number): number {
  const spell = Math.floor(ms / SPELL_MS)
  const now = isRain(spell) ? 1 : 0
  const next = isRain(spell + 1) ? 1 : 0
  const turned = (ms - spell * SPELL_MS - (SPELL_MS - TURN_MS)) / TURN_MS

  return now + (next - now) * Math.max(0, turned)
}

/** How many flakes fall in a window when `amount` of its share does. */
export function flakesIn(columns: number, rows: number, amount: number): number {
  return Math.round(((columns * rows) / CELLS_A_FLAKE) * amount)
}

/**
 * A fall of `count` flakes after `ms`, inked 0 (far) to 2 (near). With
 * `isChanging` it turns to rain now and then; without, it only snows.
 */
export function weather(
  columns: number,
  rows: number,
  ms: number,
  count: number,
  isChanging: boolean,
): Cell[] {
  const tick = ms / TICK_MS
  const wet = isChanging ? wetness(ms) : 0
  // As it turns, drops take the place of flakes, a few at a time.
  const flakes = Math.round(count * (1 - wet))
  const drops = Math.round((count - flakes) * (CELLS_A_FLAKE / CELLS_A_DROP))

  return [
    ...snowfall(columns, rows, tick, flakes),
    ...rainfall(columns, rows, tick, drops),
  ]
}

/**
 * Snow as a scene's backdrop. With `isChanging` it is the kind that turns to
 * rain now and then. In Claude Code it takes the theme's own greys.
 */
export function snowing(isChanging: boolean): Backdrop {
  return {
    count: flakesIn,
    cells: (columns, rows, ms, count) => weather(columns, rows, ms, count, isChanging),
    inks: SNOW_INKS.dark,
    lightInks: SNOW_INKS.light,
    themeInks: ['subtle', 'inactive', 'text'],
  }
}
