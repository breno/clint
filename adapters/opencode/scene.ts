import { FALLS, NAMES, SCENES } from '../claude-code/hooks/scenes.ts'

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
  resolved,
} from '../claude-code/hooks/lib/showing.ts'
export { eased } from '../claude-code/hooks/lib/work.ts'
export type { Kept, Showing } from '../claude-code/hooks/lib/showing.ts'

/**
 * What the picker offers: every scene, none, and each fall. Its values read as
 * `/clint`'s words. Of a scene it says what OpenCode shows of it: its drawings.
 */
export function choices(): { title: string; value: string; description: string; category: string }[] {
  return [
    ...NAMES.map(name => ({
      title: name,
      value: name,
      description: SCENES[name].aboutDrawings,
      category: 'Scene',
    })),
    { title: 'auto', value: 'auto', description: 'a scene by the date and the hour', category: 'Scene' },
    { title: 'off', value: 'off', description: 'no scene', category: 'Scene' },
    ...FALLS.map(fall => ({
      title: fall,
      value: fall,
      description: fall === 'storm' ? 'the thickest fall, and a faster one' : `a ${fall} fall`,
      category: 'Fall',
    })),
  ]
}
