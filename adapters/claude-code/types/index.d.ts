/** How thick a scene's backdrop falls. */
export type Fall = 'light' | 'normal' | 'heavy'
/** A scene the person can switch to. */
export type SceneName = 'xmas' | 'winter' | 'chatsubo'
/** What is showing: one scene at a time, or none. */
export type Scene = SceneName | 'off'

declare module 'claude-code' {
  interface PluginState {
    clint: {
      scene: Scene
      fall: Fall
      /** Counts up while a scene shows: each count moves the spinner on a word. */
      beat: number
    }
  }
}
