/** What the environment may say of a terminal's background, by its variables' names. */
export type Said = { CLINT_THEME?: string | undefined; COLORFGBG?: string | undefined }

/** Dark or light: as `CLINT_THEME` settles it, else as `told`, else as the environment says, else dark. */
export function isDarkBy(env: Said, told: boolean | undefined): boolean {
  if (env.CLINT_THEME === 'light' || env.CLINT_THEME === 'dark') {
    return env.CLINT_THEME === 'dark'
  }
  if (told !== undefined) {
    return told
  }
  // Set by some terminals as `foreground;background`, each one of the sixteen colors.
  const background = Number(env.COLORFGBG?.split(';').pop() ?? Number.NaN)

  return !(background === 7 || (background >= 9 && background <= 15))
}

/**
 * Whether one of Claude Code's themes is a dark one, by its name: `light` and
 * `light-ansi` are not. Nothing for `auto`, which follows the terminal and does
 * not say which way it went, nor for a theme of the person's own.
 */
export function isDarkTheme(name: unknown): boolean | undefined {
  const [, kind] = /^(dark|light)(?:-|$)/.exec(String(name)) ?? []

  return kind === undefined ? undefined : kind === 'dark'
}
