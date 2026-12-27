import type { ClientModule } from 'claude-code'

import type { Fall } from '../types'
import { MOST_CELLS, draw, fit, running } from './lib/field.ts'
import type { Running } from './lib/field.ts'
import { FRAME_MS, inksOf, paced } from './lib/showing.ts'
import { lifted } from './lib/work.ts'
import { SCENES } from './scenes.ts'
import type { SceneName } from './scenes.ts'

export type BackdropProps = { scene: SceneName; fall: Fall; isDark: boolean; isWorking: boolean }

/** Any scene's backdrop, behind the conversation. */
const Backdrop: ClientModule<BackdropProps, Running> = ({ scene, fall, isDark, isWorking }, surface) => {
  const { amounts, backdrop } = SCENES[scene]
  const amount = amounts[fall]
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
      cells(columns, rows, paced(ms, fall), most, amount),
    ),
    // The interface's own names for the colors, where the scene takes the theme's.
    themeInks ?? inksOf(backdrop, isDark),
  )
}

export default Backdrop
