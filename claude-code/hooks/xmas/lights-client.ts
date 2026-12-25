import type { ClientModule } from 'claude-code'

import { draw, rowsOf, running } from '../lib/field'
import type { Running } from '../lib/field'
import { LIGHTS_FRAME_MS, LIGHTS_INKS, LIGHTS_ROWS, lights } from '../lib/lights'

const Lights: ClientModule<null, Running> = (_, surface) => {
  const tick = running(surface, LIGHTS_FRAME_MS) / LIGHTS_FRAME_MS
  const cells = lights(surface.columns, tick, surface.isMotionReduced)
  if (cells.length === 0) {
    return surface.elements.Box({})
  }

  return draw(
    surface.elements,
    rowsOf(cells, surface.columns, LIGHTS_ROWS),
    LIGHTS_INKS,
  )
}

export default Lights
