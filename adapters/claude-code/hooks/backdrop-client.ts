import type { ClientModule } from 'claude-code'

import { MOST_CELLS, draw, fit, running } from './lib/field.ts'
import type { Running } from './lib/field.ts'
import { FRAME_MS, inksOf } from './lib/showing.ts'
import { lifted } from './lib/work.ts'
import { SCENES } from './scenes.ts'
import type { SceneName } from './scenes.ts'

export type BackdropProps = { scene: SceneName; amount: number; isDark: boolean; isWorking: boolean }

/** Any scene's backdrop, behind the conversation. */
const Backdrop: ClientModule<BackdropProps, Running> = ({ scene, amount, isDark, isWorking }, surface) => {
  const { backdrop } = SCENES[scene]
  const { count, cells, themeInks } = backdrop
  const { ms, lift } = running(surface, FRAME_MS, isWorking)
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
    fit(columns, rows, count(columns, rows, lifted(amount, lift)), most =>
      cells(columns, rows, ms, most, amount),
    ),
    // The interface's own names for the colors, where the scene takes the theme's.
    themeInks ?? inksOf(backdrop, isDark),
  )
}

export default Backdrop
