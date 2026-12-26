import { CHOICES, FALLS, SCENES, isChoice, isFall } from '../scenes.ts'
import type { Choice, Scene, SceneName } from '../scenes.ts'
import type { Fall } from '../../types'
import { dueAt } from './auto.ts'
import type { Backdrop, Drawing } from './spec.ts'
import { lifted } from './work.ts'

/**
 * What is showing, and the cells to draw for it: all a host needs that draws
 * cells itself and has no words of its own for a scene's colors.
 */

/** What is on, and how thick it falls. */
export type Showing = { scene: Scene; fall: Fall }
/** What the person picked, as it is kept: `auto` is kept as such. */
export type Kept = { scene: Choice; fall: Fall }

export const NOTHING: Showing = { scene: 'off', fall: 'normal' }

/** How often a scene moves on. */
export const FRAME_MS = 100

export const USAGE = `Usage: /clint scene [${CHOICES.join('|')}] [${FALLS.join('|')}]`

/** What was kept from the last session, or nothing where it does not read as a scene. */
export function showingOf(kept: unknown): Kept {
  if (typeof kept !== 'object' || kept === null) {
    return NOTHING
  }
  const { scene, fall } = kept as { scene?: unknown; fall?: unknown }

  return {
    scene: isChoice(scene) ? scene : NOTHING.scene,
    fall: isFall(fall) ? fall : NOTHING.fall,
  }
}

/** What shows at this moment: for `auto`, the scene that is due. Whatever draws a scene goes through here. */
export function resolved({ scene, fall }: Kept, at: Date): Showing {
  return { scene: scene === 'auto' ? dueAt(at) : scene, fall }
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
    cells: backdrop.cells(columns, rows, ms, backdrop.count(columns, rows, lifted(amount, lift)), amount),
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

/** The scene a shortcut leaves: its own, or none where its own was showing. */
export function toggled(now: Kept, name: SceneName): Kept {
  return { ...now, scene: now.scene === name ? 'off' : name }
}

/**
 * What `/clint` was asked for: `scene <name|auto|off> [fall]`, with `scene`
 * optional. Words that name nothing give `'usage'`; no words at all `'ask'`.
 */
export function asked(input: string | undefined, now: Kept): Kept | 'ask' | 'usage' {
  const words = (input ?? '').trim().split(/\s+/).filter(Boolean)
  // A host may hand over the whole line, the command's own name included.
  if (words[0]?.replace(/^\//, '') === 'clint') {
    words.shift()
  }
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

  return { scene: scene ?? now.scene, fall: fall ?? now.fall }
}
