import type { Drawing, SceneSpec } from '../../lib/spec.ts'
import { SNOW_INKS, snowing, weather } from '../../lib/weather.ts'

/** The flakes in its one row for each column of it, when the whole of the fall's share does. */
const FLAKES_A_COLUMN = 0.5
/** They fall this many times slower than the backdrop's: a line run a few times a second still shows each one sink. */
const DRIFT_SLOW = 4

/** One row of the backdrop: its flakes, and its rain in the spells that it rains. */
function drift(columns: number, ms: number, amount: number, isDark: boolean): Drawing {
  const count = Math.round(columns * FLAKES_A_COLUMN * amount)

  return {
    cells: weather(columns, 1, ms / DRIFT_SLOW, count, true),
    inks: isDark ? SNOW_INKS.dark : SNOW_INKS.light,
  }
}

/** Snow that turns to rain now and then, and wintry words. Nothing above the prompt. */
export const winter: SceneSpec = {
  about: 'snow that turns to rain now and then, wintry words',
  aboutDrawings: 'snow that turns to rain now and then',
  aboutStatusLine: 'a drift of snow that turns to rain in spells',
  amounts: { light: 0.15, normal: 0.28, heavy: 0.5 },
  backdrop: snowing(true),
  row: drift,
  doing: [
    'Shoveling the drive',
    'Stoking the fire',
    'Salting the steps',
    'Scraping the windshield',
    'Waxing the skis',
    'Layering up',
    'Brewing cocoa',
    'Watching it come down',
  ],
  done: ['Thawed', 'Shoveled', 'Hibernated', 'Frosted', 'Snowed in', 'Bundled up'],
}
