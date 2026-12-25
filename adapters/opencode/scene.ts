import { FALLS, NAMES } from '../claude-code/hooks/scenes.ts'
import type { SceneName } from '../claude-code/types'

/** What is showing and the cells to draw for it are every host's; only the picker is OpenCode's own. */
export {
  FRAME_MS,
  NOTHING,
  USAGE,
  asked,
  backdropOf,
  describe,
  showingOf,
  stripOf,
  stripRowsOf,
  toggled,
} from '../claude-code/hooks/lib/showing.ts'
export type { Showing } from '../claude-code/hooks/lib/showing.ts'

/** What the picker says of each scene: what OpenCode shows of it. */
const ABOUT: Record<SceneName, string> = {
  xmas: 'snow and a strand of lights',
  winter: 'snow that turns to rain now and then',
  chatsubo: 'neon rain and a bar sign',
}

/** What the picker offers: every scene, none, and each fall. Its values read as `/clint`'s words. */
export function choices(): { title: string; value: string; description: string; category: string }[] {
  return [
    ...NAMES.map(name => ({
      title: name,
      value: name,
      description: ABOUT[name],
      category: 'Scene',
    })),
    { title: 'off', value: 'off', description: 'no scene', category: 'Scene' },
    ...FALLS.map(fall => ({
      title: fall,
      value: fall,
      description: `a ${fall} fall`,
      category: 'Fall',
    })),
  ]
}
