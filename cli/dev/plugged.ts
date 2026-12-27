import { spawnSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

import type { Choice } from '../../adapters/claude-code/hooks/scenes.ts'
import type { Fall } from '../../adapters/claude-code/types'
import { choices } from '../../adapters/opencode/scene.ts'
import { Run, envOf, print, sleep, textOf } from './screen.ts'
import type { Capture } from './screen.ts'

/**
 * OpenCode, 1 or 2, with clint's plugin, in an empty home of its own.
 *
 * OpenCode offers a free model to a person who is not signed in, so anything
 * sent from its prompt would reach one. A scene is picked through the command
 * palette instead, and Enter is pressed only once the screen shows clint's own
 * command, and then the line that is meant in its list.
 */

const PLUGIN = fileURLToPath(new URL('../../adapters/opencode', import.meta.url))
/** How long OpenCode has to get its first screen up, and to answer a key. */
const START_MS = 60_000
export const ANSWER_MS = 10_000
/** The palette's key. */
const PALETTE = '\x10'
export const IS_UP = /ctrl\+p commands/

export type Plugged = {
  version: string
  start: (name: string, columns: number, rows: number) => Promise<Run>
  /** Ends every one that was started, and whatever they left running. */
  stop: () => void
}

/** OpenCode at `path`, with a home inside `scratch` whose config names the plugin's folder. */
export function plugged(path: string, scratch: string): Plugged {
  const home = join(scratch, 'home')
  const config = join(home, '.config', 'opencode')
  mkdirSync(config, { recursive: true })
  const env: NodeJS.ProcessEnv = {
    ...envOf(home),
    XDG_DATA_HOME: join(home, '.local', 'share'),
    XDG_STATE_HOME: join(home, '.local', 'state'),
    XDG_CACHE_HOME: join(home, '.cache'),
    // It unpacks a library there each time it starts, and leaves it.
    TMPDIR: scratch,
    OPENCODE_DISABLE_AUTOUPDATE: '1',
  }
  const running = new Set<Run>()

  const asked = spawnSync(path, ['--version'], { env, encoding: 'utf8' })
  const version = /(\d+)\.\d+\.\d+/.exec(asked.stdout)
  const isFirst = version?.[1] === '1'
  // As the README says to, for each.
  writeFileSync(
    join(config, isFirst ? 'tui.json' : 'cli.json'),
    JSON.stringify(isFirst ? { plugin: [PLUGIN] } : { plugins: [PLUGIN] }),
  )

  return {
    version: version?.[0] ?? `of no version it tells: ${asked.stdout}${asked.stderr}`,
    async start(name, columns, rows) {
      const run = new Run(path, [], { columns, rows, env, cwd: join(scratch, 'work') })
      running.add(run)
      const capture = await screenWhen(run, says(IS_UP), START_MS)
      if (!says(IS_UP)(capture)) {
        print(`${name}, instead`, capture)
        throw new Error(`${name}: its first screen never said ${IS_UP}`)
      }

      return run
    },
    stop() {
      for (const run of running) {
        run.kill()
      }
      // OpenCode 2 leaves a server running behind its window.
      if (!isFirst) {
        spawnSync(path, ['service', 'stop'], { env, stdio: 'ignore', timeout: 10_000 })
      }
    },
  }
}

/** Waits for a screen, and gives back the last one looked at either way. */
export async function screenWhen(run: Run, holds: (capture: Capture) => boolean, ms: number): Promise<Capture> {
  const end = performance.now() + ms
  let capture = await run.capture()
  while (!holds(capture) && !run.ending && performance.now() < end) {
    await sleep(100)
    capture = await run.capture()
  }

  return capture
}

export const says = (text: string | RegExp) => (capture: Capture) => {
  const screen = textOf(capture).join('\n')

  return typeof text === 'string' ? screen.includes(text) : text.test(screen)
}

/** Picks a scene, a fall or `off` from the list that clint's command in the palette opens. */
export async function pick(run: Run, word: Choice | Fall): Promise<void> {
  // A key pressed before the plugin has loaded finds a palette without it.
  await sleep(2000)
  run.send(PALETTE)
  await choose(run, 'clint: choose', 'clint: choose a scene')
  await choose(run, word, choices().find(({ value }) => value === word)?.description ?? word)
}

/** Types into the list that is opening, and presses Enter once it shows the line that was meant. */
async function choose(run: Run, words: string, line: string): Promise<void> {
  await sleep(500)
  run.send(words)
  // A longer list may have shown the line already, below the one that Enter would take.
  await sleep(500)
  const capture = await screenWhen(run, says(line), ANSWER_MS)
  if (!says(line)(capture)) {
    print('the list', capture)
    throw new Error(`OpenCode does not offer "${line}": the plugin did not load, or its commands did not`)
  }
  run.send('\r')
}
