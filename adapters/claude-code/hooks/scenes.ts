import type { Fall, Scene, SceneName } from '../types'

/**
 * What a scene is made of, beside the two drawings `register.tsx` names for it
 * (a surface module's path has to be spelled there, as a literal).
 */
export type SceneSpec = {
  /** The one line `/clint` says of it. */
  about: string
  /** The share of the window's cells its backdrop fills, for each fall. */
  amounts: Record<Fall, number>
  /** The rows its strip above the prompt takes; 0 for a scene with none. */
  bandRows: number
  /** What the spinner says in place of its own word; empty to leave it. */
  doing: readonly string[]
  /** What a finished turn says in place of its own word; empty to leave it. */
  done: readonly string[]
}

export const SCENES: Record<SceneName, SceneSpec> = {
  xmas: {
    about: 'snow, lights above the prompt, festive words',
    amounts: { light: 0.15, normal: 0.28, heavy: 0.5 },
    bandRows: 2,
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
  },
  winter: {
    about: 'snow that turns to rain now and then, wintry words',
    amounts: { light: 0.15, normal: 0.28, heavy: 0.5 },
    bandRows: 0,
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
  },
  chatsubo: {
    about: 'neon rain, a bar sign above the prompt, console-cowboy words',
    amounts: { light: 0.15, normal: 0.3, heavy: 0.55 },
    bandRows: 2,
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
  },
}

export const NAMES = Object.keys(SCENES) as SceneName[]
export const FALLS: readonly Fall[] = ['light', 'normal', 'heavy']

export function isFall(value: unknown): value is Fall {
  return FALLS.some(fall => fall === value)
}

export function isSceneName(value: unknown): value is SceneName {
  return NAMES.some(name => name === value)
}

export function isScene(value: unknown): value is Scene {
  return value === 'off' || isSceneName(value)
}

/**
 * The same word always gets the same pick, so a line keeps its words when it
 * redraws; each `step` on from there takes the next of the list.
 */
export function pick(from: readonly string[], word: string, step = 0): string {
  let sum = 0
  for (const letter of word) {
    sum = (sum * 31 + letter.charCodeAt(0)) % 65_521
  }

  return from[(sum + step) % from.length] ?? word
}
