import { spawnSync } from 'node:child_process'
import { accessSync, constants, statSync } from 'node:fs'
import { constants as os } from 'node:os'
import { delimiter, join } from 'node:path'

/** Set for the program that runs under the wrapper, so a wrapper started inside one only runs its command. */
export const WRAPPED = 'CLINT_WRAPPED'

/** The full path of a command, as a shell would find it; nothing where there is none to run. */
export function pathOf(command: string, env: NodeJS.ProcessEnv = process.env): string | undefined {
  const places = command.includes('/') ? [''] : (env.PATH ?? '').split(delimiter)
  for (const place of places) {
    const path = place === '' ? command : join(place, command)
    try {
      accessSync(path, constants.X_OK)
      if (statSync(path).isFile()) {
        return path
      }
    } catch {
      // Not here.
    }
  }

  return undefined
}

/** Runs the command on the terminal as it is, and returns its exit code. */
function direct(path: string, args: string[]): number {
  const { status, signal } = spawnSync(path, args, { stdio: 'inherit' })

  return status ?? 128 + (signal ? (os.signals[signal] ?? 0) : 0)
}

/**
 * Runs a program with the scene's backdrop painted around it, and returns its
 * exit code. Where there is no terminal on both ends to paint on, the program
 * already runs under a wrapper, or what the wrapper draws with is not
 * installed, it just runs.
 */
export async function wrap(command: string, args: string[]): Promise<number> {
  const path = pathOf(command)
  if (!path) {
    process.stderr.write(`clint: command not found: ${command}\n`)

    return 127
  }
  if (!process.stdout.isTTY || !process.stdin.isTTY || process.env[WRAPPED]) {
    return direct(path, args)
  }
  let session: typeof import('./session.ts').session
  try {
    // What the wrapper draws with is installed apart, and loaded only here.
    ;({ session } = await import('./session.ts'))
  } catch (error) {
    const reason = error instanceof Error ? error.message.split('\n')[0] : String(error)
    process.stderr.write(
      `clint: no scene this time. wrap needs its two libraries; install them once:\n\n` +
        `  cd ${import.meta.dirname} && npm ci --ignore-scripts\n\n(${reason})\n`,
    )

    // The program is what was asked for: it runs all the same, as it would alone.
    return direct(path, args)
  }

  return session(path, args)
}
