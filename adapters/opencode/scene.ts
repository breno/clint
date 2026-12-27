import { asked } from '../claude-code/hooks/lib/showing.ts'
import type { Kept } from '../claude-code/hooks/lib/showing.ts'
import { FALLS, NAMES, SCENES } from '../claude-code/hooks/scenes.ts'

/** What is showing and the cells to draw for it are every host's; only the picker is OpenCode's own. */
export {
  FRAME_MS,
  NOTHING,
  USAGE,
  asked,
  backdropOf,
  describe,
  firstOf,
  keptPath,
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

/** What a choice of the list makes of what is kept. Nothing, where its value is no word of `/clint`'s. */
export function chosen(value: unknown, now: Kept): Kept | undefined {
  const next = asked(typeof value === 'string' ? value : undefined, now)

  return next === 'ask' || next === 'usage' ? undefined : next
}

/**
 * Said once, where no scene was ever picked: nothing else tells a person that the plugin is there.
 * It ends in no full stop, which over a scene would read as a flake of snow.
 */
export const HINT = 'Pick a scene: /clint'

/**
 * What a plugin does as it starts: nothing, once it has kept a scene of its own, none included.
 * Until then it takes the scene the `clint` command keeps, which `first` reads, and where there
 * is none says the hint, once.
 */
export function starting(own: { isPicked: boolean; isHinted: boolean }, first: () => Kept | undefined): Kept | 'hint' | undefined {
  if (own.isPicked) {
    return undefined
  }

  return first() ?? (own.isHinted ? undefined : 'hint')
}
