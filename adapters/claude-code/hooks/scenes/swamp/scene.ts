import type { SceneSpec } from '../../lib/spec.ts'
import { REEDS_FRAME_MS, REEDS_INKS, REEDS_ROWS, reeds } from './reeds.ts'
import { WISP_INKS, lights, lightsIn } from './wisps.ts'

/** Will-o'-the-wisps and fireflies, dithered water above the prompt with something that looks out of it, and boggy words. */
export const swamp: SceneSpec = {
  about: "will-o'-the-wisps, rippling water and now and then a pair of eyes above the prompt, boggy words",
  aboutDrawings: "will-o'-the-wisps, rippling water and now and then a pair of eyes",
  aboutStatusLine: 'cattails and lily pads in rippling water, and now and then a pair of eyes',
  amounts: { light: 0.2, normal: 0.4, heavy: 0.7 },
  backdrop: { count: lightsIn, cells: lights, inks: WISP_INKS.dark, lightInks: WISP_INKS.light },
  strip: { rows: REEDS_ROWS, frameMs: REEDS_FRAME_MS, cells: reeds, inks: REEDS_INKS },
  doing: [
    'Wading in',
    'Poling the boat',
    'Following the fireflies',
    'Losing a boot',
    'Counting the eyes',
    'Asking the frogs',
    'Stirring the mud',
    'Parting the reeds',
    "Trusting a will-o'-the-wisp",
    'Swatting mosquitoes',
    'Testing the ground',
    'Letting it settle',
  ],
  done: ['Swamped', 'Bogged down', 'Croaked', 'Waded out', 'Steeped', 'Sank in', 'Surfaced', 'Mired'],
}
