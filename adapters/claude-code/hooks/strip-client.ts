import type { ClientModule } from 'claude-code'

import { draw, rowsOf, running } from './lib/field.ts'
import type { Running } from './lib/field.ts'
import { SCENES } from './scenes.ts'
import type { SceneName } from './scenes.ts'

export type StripProps = { scene: SceneName }

/** Any scene's strip, above the prompt. */
const Strip: ClientModule<StripProps, Running> = ({ scene }, surface) => {
  const { strip } = SCENES[scene]
  if (!strip) {
    return surface.elements.Box({})
  }
  const { ms } = running(surface, strip.frameMs)
  const cells = strip.cells(surface.columns, ms, surface.isMotionReduced)
  if (cells.length === 0) {
    return surface.elements.Box({})
  }

  return draw(surface.elements, rowsOf(cells, surface.columns, strip.rows), strip.inks)
}

export default Strip
