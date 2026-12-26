import type { SceneSpec } from '../../lib/spec.ts'
import { snowing } from '../../lib/weather.ts'
import { LIGHTS_FRAME_MS, LIGHTS_INKS, LIGHTS_ROWS, lights } from './lights.ts'

/** Snow that only snows, a strand of lights above the prompt, and festive words. */
export const xmas: SceneSpec = {
  about: 'snow, lights above the prompt, festive words',
  aboutDrawings: 'snow and a strand of lights',
  aboutStatusLine: 'a strand of twinkling lights',
  amounts: { light: 0.15, normal: 0.28, heavy: 0.5 },
  backdrop: snowing(false),
  strip: {
    rows: LIGHTS_ROWS,
    frameMs: LIGHTS_FRAME_MS,
    cells: (columns, ms, isStill) => lights(columns, ms / LIGHTS_FRAME_MS, isStill),
    inks: LIGHTS_INKS,
  },
  doing: [
    'Decking the halls',
    'Jingling',
    'Checking the list twice',
    'Wrapping presents',
    'Hanging stockings',
    'Feeding the reindeer',
    'Roasting chestnuts',
    'Untangling the lights',
    'Icing gingerbread',
    'Dashing through the snow',
  ],
  done: ['Sleighed', 'Jingled', 'Unwrapped', 'Caroled', 'Mulled', 'Merrymade'],
}
