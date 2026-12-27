import type { Drawing, SceneSpec } from '../../lib/spec.ts'
import { GLYPH_INKS, glyphs, trailsIn } from './glyphs.ts'

/** The trails that cross its one row, for each column of it, when the whole of the fall's share does. */
const TRAILS_A_COLUMN = 0.5
/** They fall this many times slower than the backdrop's: a line run once a second still shows each one fade. */
const ROW_SLOW = 4

/** One row of the backdrop. */
function row(columns: number, ms: number, amount: number, isDark: boolean): Drawing {
  return {
    cells: glyphs(columns, 1, ms / ROW_SLOW, Math.round(columns * TRAILS_A_COLUMN * amount)),
    inks: isDark ? GLYPH_INKS.dark : GLYPH_INKS.light,
  }
}

/** Green glyphs that rain down the window, and an operator's words. Nothing above the prompt. */
export const construct: SceneSpec = {
  about: "green glyph rain, a signal operator's words",
  aboutDrawings: 'green glyph rain',
  amounts: { light: 0.12, normal: 0.25, heavy: 0.45, storm: 1.6 },
  backdrop: { count: trailsIn, cells: glyphs, inks: GLYPH_INKS.dark, lightInks: GLYPH_INKS.light },
  row,
  doing: [
    'Tracing the signal',
    'Watching the columns',
    'Tuning the receiver',
    'Following a thread',
    'Deciphering',
    'Reading between the lines',
    'Patching the line through',
    'Counting the glyphs',
    'Finding an exit',
    'Holding the line',
  ],
  done: ['Traced', 'Decoded', 'Deciphered', 'Transcribed', 'Patched through', 'Signed off'],
}
