/**
 * A backdrop falls heavier while a turn runs, and calms while the program
 * waits for the person. A host that knows which it is keeps a `lift`, from 0
 * at rest to 1 in a turn, moves it on with each frame, and draws the fall by it.
 */

/** How much more falls in a turn than the person picked: a little under a step, from `light` to `normal`. */
const MORE = 0.6
/** How long it takes to get there, and back. */
export const EASE_MS = 2500

/** The lift `ms` later, on its way up while a turn runs and down while none does. */
export function eased(lift: number, isWorking: boolean, ms: number): number {
  const step = ms / EASE_MS

  return isWorking ? Math.min(1, lift + step) : Math.max(0, lift - step)
}

/** The share of the window that falls at this lift, where the person picked `amount`. */
export function lifted(amount: number, lift: number): number {
  const more = amount * (1 + MORE * lift)

  // A storm is past a whole share to begin with, and has no such end.
  return amount > 1 ? more : Math.min(1, more)
}
