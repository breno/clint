import type { ClientModule } from 'claude-code'

import { MOST_CELLS, draw, fit, running } from '../lib/field'
import type { Running } from '../lib/field'
import { CELLS_A_DROP, rainfall, staticOf } from '../lib/rain'

export type RainProps = { amount: number }

const FRAME_MS = 100
/** The unit the rain's speeds are in. */
const TICK_MS = 80
/** The share of the streaks that fall through the light of a sign. */
const LIT_SHARE = 0.16
/**
 * The row's own color (far drops and static), then a streak and its bright
 * foot in the cold light of the street, then in the light of a sign.
 */
const INKS = ['#24405a', '#2a7f96', '#63f2ff', '#8f2c7c', '#ff4fd8'] as const
/** Light rain is only rain: the static starts at the normal fall. */
const STATIC_FROM = 0.25

const Rain: ClientModule<RainProps, Running> = ({ amount }, surface) => {
  const tick = running(surface, FRAME_MS) / TICK_MS
  const rows = surface.rows
  const columns = Math.min(
    surface.columns,
    Math.floor(MOST_CELLS / Math.max(1, rows)),
  )
  if (surface.isMotionReduced || rows < 1 || columns < 1) {
    return surface.elements.Box({})
  }
  const count = Math.round(((columns * rows) / CELLS_A_DROP) * amount)
  const fuzz = amount >= STATIC_FROM ? staticOf(columns, rows, tick) : []

  return draw(
    surface.elements,
    fit(columns, rows, count, most => [
      ...fuzz,
      ...rainfall(columns, rows, tick, most, LIT_SHARE),
    ]),
    INKS,
  )
}

export default Rain
