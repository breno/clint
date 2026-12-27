/**
 * How an ink is told to a terminal, for the programs that write to one
 * themselves: the wrapper and the status lines. Nothing here needs anything
 * installed.
 */

/** How a terminal takes color: 24-bit, the 256, or none at all. */
export type Depth = 'true' | '256' | 'none'

/**
 * What the environment says of it. `NO_COLOR` set to anything asks for none;
 * `COLORTERM` names a terminal that takes 24-bit; any other gets the 256. GNU
 * screen, which sets `STY`, hands on the `COLORTERM` of the terminal around it
 * and shows 24-bit colors as others.
 */
export function depthBy(env: NodeJS.ProcessEnv): Depth {
  if (env.NO_COLOR) {
    return 'none'
  }

  return !env.STY && /^(truecolor|24bit)$/.test(env.COLORTERM ?? '') ? 'true' : '256'
}

/**
 * The foreground a hex ink sets, as the numbers a terminal is told it in.
 * Nothing where it takes no color: the cell then shows in the terminal's own.
 */
export function penOf(hex: string, depth: Depth): string {
  if (depth === 'none') {
    return ''
  }
  const red = parseInt(hex.slice(1, 3), 16)
  const green = parseInt(hex.slice(3, 5), 16)
  const blue = parseInt(hex.slice(5, 7), 16)

  return depth === 'true' ? `38;2;${red};${green};${blue}` : `38;5;${nearest(red, green, blue)}`
}

const STEPS = [0, 95, 135, 175, 215, 255]

/** The closest of the 256 colors: one of the cube's, or a gray where that is nearer. */
export function nearest(red: number, green: number, blue: number): number {
  const step = (value: number): number =>
    STEPS.reduce((best, _, at) =>
      Math.abs((STEPS[at] ?? 0) - value) < Math.abs((STEPS[best] ?? 0) - value) ? at : best,
    0)
  const [r, g, b] = [step(red), step(green), step(blue)]
  const gray = Math.max(0, Math.min(23, Math.round(((red + green + blue) / 3 - 8) / 10)))
  const far = (to: readonly [number, number, number]): number =>
    (to[0] - red) ** 2 + (to[1] - green) ** 2 + (to[2] - blue) ** 2
  const shade = 8 + gray * 10

  return far([shade, shade, shade]) < far([STEPS[r] ?? 0, STEPS[g] ?? 0, STEPS[b] ?? 0])
    ? 232 + gray
    : 16 + 36 * r + 6 * g + b
}
