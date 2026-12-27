import { CHOICES, FALLS, SCENES, isChoice, isFall } from '../scenes.ts'
import type { Choice, Scene, SceneName } from '../scenes.ts'
import type { Fall, Words } from '../../types'
import { dueAt } from './auto.ts'
import type { Backdrop, Drawing } from './spec.ts'
import { lifted } from './work.ts'

/**
 * What is showing, and the cells to draw for it: all a host needs that draws
 * cells itself and has no words of its own for a scene's colors.
 */

/** What is on, how thick it falls, and whether its words show. */
export type Showing = { scene: Scene; fall: Fall; words?: Words }
/** What the person picked, as it is kept: `auto` is kept as such. With nothing kept of the words, they are on. */
export type Kept = { scene: Choice; fall: Fall; words?: Words }

export const NOTHING: Showing = { scene: 'off', fall: 'normal' }

/** How often a scene moves on. */
export const FRAME_MS = 100
/** How much faster than at the other falls a scene moves in a storm. */
const STORM_PACE = 1.7

/** How long a scene has run by its own clock, which a storm speeds up, after `ms` on the wall's. */
export function paced(ms: number, fall: Fall): number {
  return fall === 'storm' ? ms * STORM_PACE : ms
}

export const USAGE = `Usage: /clint scene [${CHOICES.join('|')}] [${FALLS.join('|')}]`

export const WORDS_USAGE = 'Usage: /clint words [on|off]'

export function isWords(value: unknown): value is Words {
  return value === 'on' || value === 'off'
}

/** What was kept from the last session, or nothing where it does not read as a scene. */
export function showingOf(kept: unknown): Kept {
  if (typeof kept !== 'object' || kept === null) {
    return NOTHING
  }
  const { scene, fall, words } = kept as { scene?: unknown; fall?: unknown; words?: unknown }

  return {
    scene: isChoice(scene) ? scene : NOTHING.scene,
    fall: isFall(fall) ? fall : NOTHING.fall,
    ...(isWords(words) ? { words } : {}),
  }
}

/** What shows at this moment: for `auto`, the scene that is due. Whatever draws a scene goes through here. */
export function resolved(kept: Kept, at: Date): Showing {
  return { ...kept, scene: kept.scene === 'auto' ? dueAt(at) : kept.scene }
}

/** The colors of a backdrop's inks, on a dark or on a light theme. */
export function inksOf({ inks, lightInks }: Backdrop, isDark: boolean): readonly string[] {
  return isDark ? inks : (lightInks ?? inks)
}

/**
 * A scene's backdrop after `ms`, for a window of this size, and the colors of
 * its inks. `lift` is how far a running turn has it, where the host knows of one.
 */
export function backdropOf(
  showing: { scene: SceneName; fall: Fall },
  columns: number,
  rows: number,
  ms: number,
  isDark: boolean,
  lift = 0,
): Drawing {
  const { amounts, backdrop } = SCENES[showing.scene]
  const amount = amounts[showing.fall]

  return {
    cells: backdrop.cells(columns, rows, paced(ms, showing.fall), backdrop.count(columns, rows, lifted(amount, lift)), amount),
    inks: inksOf(backdrop, isDark),
  }
}

/** The rows a scene's strip takes; none for a scene without one, or for no scene. */
export function stripRowsOf(scene: Scene): number {
  return scene === 'off' ? 0 : (SCENES[scene].strip?.rows ?? 0)
}

/** A scene's strip after `ms`, across `columns`, and the colors of its inks. */
export function stripOf(scene: SceneName, columns: number, ms: number): Drawing {
  const { strip } = SCENES[scene]

  return strip ? { cells: strip.cells(columns, ms), inks: strip.inks } : { cells: [], inks: [] }
}

/** One line on what is showing. */
export function describe(kept: Kept, at = new Date()): string {
  const { scene, fall } = kept
  const now = scene === 'auto' ? `, now ${resolved(kept, at).scene}` : ''

  return scene === 'off' ? 'Scene: off.' : `Scene: ${scene}${now}. Fall: ${fall}.`
}

/** One line on whose words show. */
export function describeWords(words: Words = 'on'): string {
  return words === 'off' ? 'Words: off. The program keeps its own.' : 'Words: on.'
}

/** The words typed after `/clint`. A host may hand over the whole line, the command's own name included. */
function typedIn(input: string | undefined): string[] {
  const words = (input ?? '').trim().split(/\s+/).filter(Boolean)

  return words[0]?.replace(/^\//, '') === 'clint' ? words.slice(1) : words
}

/** What `/clint words [on|off]` was asked for, or nothing where something else was. */
export function askedWords(input: string | undefined): Words | 'ask' | 'usage' | undefined {
  const [first, word, ...more] = typedIn(input)
  if (first !== 'words') {
    return undefined
  }
  if (word === undefined) {
    return 'ask'
  }

  return isWords(word) && more.length === 0 ? word : 'usage'
}

/**
 * What `/clint` was asked for: `scene <name|auto|off> [fall]`, with `scene`
 * optional. Words that name nothing give `'usage'`; no words at all `'ask'`.
 */
export function asked(input: string | undefined, now: Kept): Kept | 'ask' | 'usage' {
  const words = typedIn(input)
  if (words[0] === 'scene') {
    words.shift()
  }
  if (words.length === 0) {
    return 'ask'
  }
  // One scene and one fall at most, in either order.
  let scene: Kept['scene'] | undefined
  let fall: Kept['fall'] | undefined
  for (const word of words) {
    if (scene === undefined && isChoice(word)) {
      scene = word
    } else if (fall === undefined && isFall(word)) {
      fall = word
    } else {
      return 'usage'
    }
  }

  return { ...now, scene: scene ?? now.scene, fall: fall ?? now.fall }
}
