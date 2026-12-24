import type { ClientModule } from 'claude-code'

import { MOST_CELLS, draw, fit, noise, running } from '../lib/field'
import type { Running } from '../lib/field'
import { CELLS_A_DROP, rainfall } from '../lib/rain'
import { CELLS_A_FLAKE, snowfall } from '../lib/snow'

export type WeatherProps = {
  amount: number
  /** Whether the snow turns to rain now and then. Without it, it only snows. */
  isChanging: boolean
}

const FRAME_MS = 100
/** The unit the speeds of the snow and the rain are in. */
const TICK_MS = 80
const SEED = 0x3e47
/** The color of each layer, by the interface's own names so it suits any theme. */
const INKS = ['subtle', 'inactive', 'text'] as const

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

const Weather: ClientModule<WeatherProps, Running> = ({ amount, isChanging }, surface) => {
  const ms = running(surface, FRAME_MS)
  const tick = ms / TICK_MS
  const rows = surface.rows
  const columns = Math.min(
    surface.columns,
    Math.floor(MOST_CELLS / Math.max(1, rows)),
  )
  if (surface.isMotionReduced || rows < 1 || columns < 1) {
    return surface.elements.Box({})
  }
  const wet = isChanging ? wetness(ms) : 0
  const count = Math.round(((columns * rows) / CELLS_A_FLAKE) * amount)

  return draw(
    surface.elements,
    fit(columns, rows, count, most => {
      // As it turns, drops take the place of flakes, a few at a time.
      const flakes = Math.round(most * (1 - wet))
      const drops = Math.round((most - flakes) * (CELLS_A_FLAKE / CELLS_A_DROP))

      return [
        ...snowfall(columns, rows, tick, flakes),
        ...rainfall(columns, rows, tick, drops),
      ]
    }),
    INKS,
  )
}

export default Weather
