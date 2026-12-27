import { spawnSync } from 'node:child_process'
import { accessSync, constants, existsSync, statSync } from 'node:fs'
import { constants as os } from 'node:os'
import { delimiter, join } from 'node:path'

import { NOTHING } from '../adapters/claude-code/hooks/lib/showing.ts'
import { statePath, writeState } from './state.ts'

/** Set for the program that runs under the wrapper, so a wrapper started inside one only runs its command. */
export const WRAPPED = 'CLINT_WRAPPED'
/** Said once, where the picker of a first run ended with no scene: by a key, or with no key in its time. */
const UNPICKED = 'clint: no scene was picked, so the program starts without one. To pick one later: clint pick\n'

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
 *
 * The first time, where no scene was ever picked or declined, the picker opens
 * before the program starts: see `offer` in `pick.ts`. `limitMs` is how long it
 * waits for a first key, where that is not the picker's own time.
 */
export async function wrap(command: string, args: string[], limitMs?: number): Promise<number> {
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

  let ahead: Buffer = Buffer.alloc(0)
  // With anything kept, a scene or none, there is nothing to ask, and the picker is not loaded.
  if (!existsSync(statePath())) {
    const { offer } = await import('./pick.ts')
    const { code, now, end, ahead: typed } = await offer(limitMs)
    // A signal ended it, and the program with it.
    if (code >= 128) {
      return code
    }
    if (end) {
      try {
        // A key that skips is kept as no scene, and so is no key at all, so that this is asked once.
        writeState(end === 'keep' && now ? { ...NOTHING, ...now } : NOTHING)
      } catch {
        // Nowhere to keep it: the program starts all the same, and this is asked again.
      }
    }
    if (end === 'leave') {
      process.stderr.write(UNPICKED)
    }
    // Keys typed before the picker could open were the program's, and go to it.
    ahead = typed
  }

  return session(path, args, ahead)
}
