import type { SceneSpec } from '../../lib/spec.ts'
import { COALS_FRAME_MS, COALS_ROWS, COAL_INKS, coals } from './coals.ts'
import { EMBER_INKS, embers, embersIn } from './embers.ts'

/** Embers that rise and go out, a bed of coals above the prompt, and words for the way down, after Dante. */
export const inferno: SceneSpec = {
  about: 'rising embers, a bed of coals above the prompt, words for the way down, after Dante',
  aboutDrawings: 'rising embers and a bed of coals',
  aboutStatusLine: 'a bed of coals with slow heat moving through it',
  amounts: { light: 0.2, normal: 0.4, heavy: 0.7 },
  backdrop: { count: embersIn, cells: embers, inks: EMBER_INKS.dark, lightInks: EMBER_INKS.light },
  strip: { rows: COALS_ROWS, frameMs: COALS_FRAME_MS, cells: coals, inks: COAL_INKS },
  // In the order of the poem, from its first line to its last, with some work at the furnace.
  doing: [
    'Nel mezzo del cammin',
    'Losing the straight way',
    'Following Virgil',
    'Abandoning all hope',
    'Hailing the ferryman',
    'Stoking the furnace',
    'Going down a circle',
    'Feeding Cerberus',
    'Crossing the Styx',
    'Raking the coals',
    'Skating on Cocytus',
    'Climbing back to the stars',
  ],
  done: ['Smoldered', 'Scorched', 'Charred', 'Tempered', 'Descended', 'Harrowed', 'Ferried across', 'Rebeheld the stars'],
}
