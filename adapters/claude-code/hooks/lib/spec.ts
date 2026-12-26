import type { Fall } from '../../types'
import type { Cell } from './cells.ts'

/**
 * What a scene is made of. Each scene's folder under `scenes/` exports one of
 * these, and `scenes.ts` lists them: every program that shows a scene reads it
 * from there, so nothing else has to know a scene by name.
 */

/** Cells, and the color of each ink they name. */
export type Drawing = { cells: Cell[]; inks: readonly string[] }

/** What falls behind the conversation. */
export type Backdrop = {
  /** How many pieces fall in a window of this size when `amount` of its share does. */
  count: (columns: number, rows: number, amount: number) => number
  /**
   * `count` pieces after `ms`. A pure function of what it is given, so a
   * resize or a dropped frame cannot put it out of step. A cell outside the
   * window is left out by whoever draws.
   *
   * `amount` is the share the person picked. While a turn runs `count` goes up
   * from that share's own and `amount` stays: so one piece more must leave the
   * others where they are.
   */
  cells: (columns: number, rows: number, ms: number, count: number, amount: number) => Cell[]
  /** The color of each ink, as `#rrggbb`. Ink 0 is the faintest: it colors the row. */
  inks: readonly string[]
  /** The same for a light theme, where the colors differ. */
  lightInks?: readonly string[]
  /** In Claude Code, the interface's own names for those colors, where the scene takes the theme's. */
  themeInks?: readonly string[]
}

/** What is drawn above the prompt. */
export type Strip = {
  /** The rows it takes. */
  rows: number
  /** How often it moves on. */
  frameMs: number
  /** Its cells across `columns` after `ms`, inside its rows. `isStill` holds it at rest. */
  cells: (columns: number, ms: number, isStill?: boolean) => Cell[]
  /** The color of each ink, as `#rrggbb`. */
  inks: readonly string[]
}

export type SceneSpec = {
  /** What is said of it where all of it shows: by `/clint` in Claude Code. */
  about: string
  /** What is said of it where only its drawings show: by OpenCode's picker. */
  aboutDrawings: string
  /** What is said of it where only a status line shows it: by the shortcuts of agy and Grok. */
  aboutStatusLine: string
  /** The share of the window's cells its backdrop fills, for each fall. */
  amounts: Record<Fall, number>
  backdrop: Backdrop
  /** Left out by a scene with nothing above the prompt. */
  strip?: Strip
  /**
   * For a scene with no strip: one row of it, `columns` wide, for a status
   * line, which is the only place some programs let a scene draw.
   */
  row?: (columns: number, ms: number, amount: number, isDark: boolean) => Drawing
  /** What the spinner says in place of its own word; empty to leave it. */
  doing: readonly string[]
  /** What a finished turn says in place of its own word; empty to leave it. */
  done: readonly string[]
}
