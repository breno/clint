import type { Fall } from '../types'
import type { SceneSpec } from './lib/spec.ts'
import { chatsubo } from './scenes/chatsubo/scene.ts'
import { construct } from './scenes/construct/scene.ts'
import { inferno } from './scenes/inferno/scene.ts'
import { swamp } from './scenes/swamp/scene.ts'
import { winter } from './scenes/winter/scene.ts'
import { xmas } from './scenes/xmas/scene.ts'

/**
 * Every scene there is, in the order they are offered. A scene is its folder
 * under `scenes/` and its line here: its name is the one it has in this list.
 */
export const SCENES = { xmas, winter, chatsubo, inferno, swamp, construct } satisfies Record<string, SceneSpec>

/** A scene the person can switch to. */
export type SceneName = keyof typeof SCENES
/** What is showing: one scene at a time, or none. */
export type Scene = SceneName | 'off'

/** What a person can pick: a scene, none, or `auto`, which goes by the clock (`lib/auto.ts`). */
export type Choice = Scene | 'auto'

export const NAMES = Object.keys(SCENES) as SceneName[]
export const CHOICES: readonly Choice[] = [...NAMES, 'auto', 'off']
export const FALLS: readonly Fall[] = ['light', 'normal', 'heavy', 'storm']

export function isFall(value: unknown): value is Fall {
  return FALLS.some(fall => fall === value)
}

export function isSceneName(value: unknown): value is SceneName {
  return NAMES.some(name => name === value)
}

export function isChoice(value: unknown): value is Choice {
  return CHOICES.some(choice => choice === value)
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
