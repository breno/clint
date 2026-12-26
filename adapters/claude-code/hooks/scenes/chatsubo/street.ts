import { TICK_MS } from '../../lib/cells.ts'
import type { Cell } from '../../lib/cells.ts'
import { CELLS_A_DROP, rainfall, staticOf } from '../../lib/rain.ts'

/** The share of the streaks that fall through the light of a sign. */
const LIT_SHARE = 0.16
/** Light rain is only rain: the static starts at the normal fall. */
const STATIC_FROM = 0.25

/**
 * The row's own color (far drops and static), then a streak and its bright
 * foot in the cold light of the street, then in the light of a sign.
 */
export const STREET_INKS = [
  '#24405a',
  '#2a7f96',
  '#63f2ff',
  '#8f2c7c',
  '#ff4fd8',
] as const
/** The same on a light theme, where the faint ones are the pale ones. */
export const STREET_LIGHT_INKS = [
  '#bccad6',
  '#6fa9b8',
  '#0f7d92',
  '#cf9cc4',
  '#b0269a',
] as const

/** How many drops fall in a window when `amount` of its share does. */
export function dropsIn(columns: number, rows: number, amount: number): number {
  return Math.round(((columns * rows) / CELLS_A_DROP) * amount)
}

/**
 * Rain over a street of signs after `ms`: `count` drops, inked by
 * `STREET_INKS`, and from the normal `amount` up, static rolling down as on a
 * set tuned to a dead channel.
 */
export function street(
  columns: number,
  rows: number,
  ms: number,
  count: number,
  amount: number,
): Cell[] {
  const tick = ms / TICK_MS

  return [
    ...(amount >= STATIC_FROM ? staticOf(columns, rows, tick) : []),
    ...rainfall(columns, rows, tick, count, LIT_SHARE),
  ]
}
