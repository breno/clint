import type { SceneSpec } from '../../lib/spec.ts'
import { NEON_FRAME_MS, NEON_INKS, NEON_ROWS, neon } from './neon.ts'
import { STREET_INKS, STREET_LIGHT_INKS, dropsIn, street } from './street.ts'

/** Rain over a street of signs, a bar's sign above the prompt, and console-cowboy words. */
export const chatsubo: SceneSpec = {
  about: 'neon rain, a bar sign above the prompt, console-cowboy words',
  aboutDrawings: 'neon rain and a bar sign',
  aboutStatusLine: 'a flickering neon bar sign and its reflection',
  amounts: { light: 0.15, normal: 0.3, heavy: 0.55 },
  backdrop: { count: dropsIn, cells: street, inks: STREET_INKS, lightInks: STREET_LIGHT_INKS },
  strip: {
    rows: NEON_ROWS,
    frameMs: NEON_FRAME_MS,
    cells: (columns, ms, isStill) => neon(columns, Math.floor(ms / NEON_FRAME_MS), isStill),
    inks: NEON_INKS,
  },
  doing: [
    'Jacking in',
    'Cutting ice',
    'Riding the grid',
    'Fencing hot RAM',
    'Splicing the feed',
    'Ghosting the trace',
    'Tuning the dead channel',
    'Pouring a draft',
    'Wiping down the bar',
    'Bribing the bartender',
    'Dodging black ice',
    'Burning chrome',
  ],
  done: ['Jacked in', 'Flatlined', 'Iced', 'Decked', 'Spliced', 'Ghosted'],
}
