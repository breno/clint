import type { ClientModule } from 'claude-code'

import { MOST_CELLS, draw, fit, running } from '../lib/field'
import type { Running } from '../lib/field'
import { STREET_INKS, dropsIn, street } from '../lib/street'

export type RainProps = { amount: number }

const FRAME_MS = 100

const Rain: ClientModule<RainProps, Running> = ({ amount }, surface) => {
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
    fit(columns, rows, dropsIn(columns, rows, amount), most =>
      street(columns, rows, ms, most, amount),
    ),
    STREET_INKS,
  )
}

export default Rain
