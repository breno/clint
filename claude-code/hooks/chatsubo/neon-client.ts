import type { ClientModule } from 'claude-code'

import { draw, rowsOf, running } from '../lib/field'
import type { Running } from '../lib/field'
import { NEON_FRAME_MS, NEON_INKS, NEON_ROWS, neon } from '../lib/neon'

const Neon: ClientModule<null, Running> = (_, surface) => {
  const frame = Math.floor(running(surface, NEON_FRAME_MS) / NEON_FRAME_MS)
  const cells = neon(surface.columns, frame, surface.isMotionReduced)
  if (cells.length === 0) {
    return surface.elements.Box({})
  }

  return draw(
    surface.elements,
    rowsOf(cells, surface.columns, NEON_ROWS),
    NEON_INKS,
  )
}

export default Neon
