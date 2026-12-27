/** How thick a scene's backdrop falls. */
export type Fall = 'light' | 'normal' | 'heavy' | 'storm'

/** Whose words show while a turn runs: with `on` the scene's, with `off` the program's own. */
export type Words = 'on' | 'off'

declare module 'claude-code' {
  interface PluginState {
    clint: {
      /**
       * What was picked: the name of a scene, `auto` or `off`. A word here, since
       * the scenes are listed in `hooks/scenes.ts` and this file has to stand alone.
       */
      scene: string
      /** The name of the scene that `auto` stands for now. */
      due: string
      fall: Fall
      words: Words
      /** How often a scene was turned off: the next one is drawn afresh, by a key of its own. */
      rests: number
      /** Counts up while a scene shows: each count moves the spinner on a word. */
      beat: number
      /** Whether the scenes take their colors for a dark theme, or for a light one. */
      isDark: boolean
    }
  }
}
