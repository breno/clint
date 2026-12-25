import type { ClientModule } from 'claude-code'

import { MOST_CELLS, draw, fit, running } from '../lib/field'
import type { Running } from '../lib/field'
import { flakesIn, weather } from '../lib/weather'

export type WeatherProps = {
  amount: number
  /** Whether the snow turns to rain now and then. Without it, it only snows. */
  isChanging: boolean
}

const FRAME_MS = 100
/** The color of each layer, by the interface's own names so it suits any theme. */
const INKS = ['subtle', 'inactive', 'text'] as const

const Weather: ClientModule<WeatherProps, Running> = ({ amount, isChanging }, surface) => {
  const ms = running(surface, FRAME_MS)
  const rows = surface.rows
  const columns = Math.min(
    surface.columns,
    Math.floor(MOST_CELLS / Math.max(1, rows)),
  )
  if (surface.isMotionReduced || rows < 1 || columns < 1) {
    return surface.elements.Box({})
  }

  return draw(
    surface.elements,
    fit(columns, rows, flakesIn(columns, rows, amount), most =>
      weather(columns, rows, ms, most, isChanging),
    ),
    INKS,
  )
}

export default Weather
