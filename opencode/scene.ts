import type { Cell } from '../claude-code/hooks/lib/cells'
import { LIGHTS_FRAME_MS, LIGHTS_INKS, lights } from '../claude-code/hooks/lib/lights'
import { NEON_FRAME_MS, NEON_INKS, neon } from '../claude-code/hooks/lib/neon'
import { STREET_INKS, dropsIn, street } from '../claude-code/hooks/lib/street'
import { flakesIn, weather } from '../claude-code/hooks/lib/weather'
import { FALLS, NAMES, SCENES, isFall, isScene } from '../claude-code/hooks/scenes'
import type { Fall, Scene, SceneName } from '../claude-code/types'

/** What is on, and how thick it falls. */
export type Showing = { scene: Scene; fall: Fall }

export const NOTHING: Showing = { scene: 'off', fall: 'normal' }

/** How often a scene moves on. */
export const FRAME_MS = 100

/** Far to near, for a dark and for a light theme: the far flakes are the faint ones. */
const SNOW_INKS = {
  dark: ['#4a5261', '#8791a3', '#e8ecf3'],
  light: ['#c3c9d4', '#8b94a5', '#3f4654'],
} as const

/** What the picker says of each scene: what OpenCode shows of it. */
const ABOUT: Record<SceneName, string> = {
  xmas: 'snow and a strand of lights',
  winter: 'snow that turns to rain now and then',
  chatsubo: 'neon rain and a bar sign',
}

export const USAGE = `Usage: /clint scene [${[...NAMES, 'off'].join('|')}] [${FALLS.join('|')}]`

/** What was kept from the last session, or nothing where it does not read as a scene. */
export function showingOf(kept: unknown): Showing {
  if (typeof kept !== 'object' || kept === null) {
    return NOTHING
  }
  const { scene, fall } = kept as { scene?: unknown; fall?: unknown }

  return {
    scene: isScene(scene) ? scene : NOTHING.scene,
    fall: isFall(fall) ? fall : NOTHING.fall,
  }
}

/** A scene's backdrop after `ms`, for a window of this size, and the colors of its inks. */
export function backdropOf(
  showing: { scene: SceneName; fall: Fall },
  columns: number,
  rows: number,
  ms: number,
  isDark: boolean,
): { cells: Cell[]; inks: readonly string[] } {
  const amount = SCENES[showing.scene].amounts[showing.fall]
  if (showing.scene === 'chatsubo') {
    return {
      cells: street(columns, rows, ms, dropsIn(columns, rows, amount), amount),
      inks: STREET_INKS,
    }
  }

  return {
    cells: weather(
      columns,
      rows,
      ms,
      flakesIn(columns, rows, amount),
      showing.scene === 'winter',
    ),
    inks: isDark ? SNOW_INKS.dark : SNOW_INKS.light,
  }
}

/** The rows a scene's strip takes; none for a scene without one, or for no scene. */
export function stripRowsOf(scene: Scene): number {
  return scene === 'off' ? 0 : SCENES[scene].bandRows
}

/** A scene's strip after `ms`, across `columns`, and the colors of its inks. */
export function stripOf(
  scene: SceneName,
  columns: number,
  ms: number,
): { cells: Cell[]; inks: readonly string[] } {
  if (scene === 'chatsubo') {
    return {
      cells: neon(columns, Math.floor(ms / NEON_FRAME_MS)),
      inks: NEON_INKS,
    }
  }
  if (scene === 'xmas') {
    return { cells: lights(columns, ms / LIGHTS_FRAME_MS), inks: LIGHTS_INKS }
  }

  return { cells: [], inks: [] }
}

/** One line on what is showing. */
export function describe({ scene, fall }: Showing): string {
  return scene === 'off' ? 'Scene: off.' : `Scene: ${scene}. Fall: ${fall}.`
}

/** The scene a shortcut leaves: its own, or none where its own was showing. */
export function toggled(now: Showing, name: SceneName): Showing {
  return { ...now, scene: now.scene === name ? 'off' : name }
}

/**
 * What `/clint` was asked for: `scene <name|off> [fall]`, with `scene`
 * optional. Words that name nothing give `'usage'`; no words at all `'ask'`.
 */
export function asked(input: string | undefined, now: Showing): Showing | 'ask' | 'usage' {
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
  let next = now
  for (const word of words) {
    if (isScene(word)) {
      next = { ...next, scene: word }
    } else if (isFall(word)) {
      next = { ...next, fall: word }
    } else {
      return 'usage'
    }
  }

  return words.length > 2 ? 'usage' : next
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
