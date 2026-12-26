import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { FRAME_MS, stripOf } from '../../adapters/claude-code/hooks/lib/showing.ts'
import { pathOf } from '../wrap.ts'
import { marksOf } from './judge.ts'
import { Run, envOf, leftOn, print, sleep, textOf } from './screen.ts'
import type { Capture } from './screen.ts'

/**
 * Checks the plugin in OpenCode itself, 1 or 2: `node cli/dev/opencode.ts
 * <command>`. In an empty home whose config names the plugin's folder, it
 * looks for the scene's cells on OpenCode's first screen, before a scene is
 * picked, after, in the next session, and once it is off again. It exits with
 * 1 if anything was not as it should be.
 *
 * OpenCode offers a free model to a person who is not signed in, so anything
 * sent from its prompt would reach one. The scene is picked in the command
 * palette instead, and Enter is pressed only once the palette shows clint's
 * own command.
 */

const PLUGIN = fileURLToPath(new URL('../../adapters/opencode', import.meta.url))
const [COLUMNS, ROWS] = [100, 30]
/** How long OpenCode has to get its first screen up, and to answer a key. */
const START_MS = 60_000
const ANSWER_MS = 10_000
/** Fewer flakes than this on a whole screen is no snow, and fewer lights no strand. */
const FEWEST = 5
/** The palette's key, and what it calls the scene. */
const PALETTE = '\x10'
const XMAS = 'clint: xmas on or off'
const IS_UP = /ctrl\+p commands/

const command = process.argv[2]
const path = command === undefined ? undefined : pathOf(command)
if (!path) {
  process.stdout.write(`FAIL  ${command ?? 'no command was named, or it'} is not installed\n`)
  process.exit(1)
}

const scratch = mkdtempSync(join(process.env.RUNNER_TEMP || tmpdir(), 'clint-opencode-'))
const home = join(scratch, 'home')
const env: NodeJS.ProcessEnv = { ...envOf(home), OPENCODE_DISABLE_AUTOUPDATE: '1' }
const running = new Set<Run>()

/** Every flake and every light the scene draws, each with its colors. */
const snow = marksOf({ scene: 'xmas', fall: 'normal' }, COLUMNS, ROWS)
const strand = new Set<string>()
for (let ms = 0; ms < 60_000; ms += FRAME_MS) {
  const { cells, inks } = stripOf('xmas', COLUMNS, ms)
  for (const { glyph, ink } of cells) {
    strand.add(`${glyph} ${inks[ink]}`)
  }
}

let failures = 0
function say(isFine: boolean, line: string, capture?: Capture): void {
  failures += isFine ? 0 : 1
  process.stdout.write(`${isFine ? 'ok  ' : 'FAIL'}  ${line}\n`)
  if (!isFine && capture) {
    print('what it showed', capture)
  }
}

/** Where a capture shows what a scene draws. */
function placesOf({ cells }: Capture, marks: Set<string>): string[] {
  return cells.flatMap(({ glyph, ink }, at) => (marks.has(`${glyph} ${ink}`) ? [`${at} ${glyph} ${ink}`] : []))
}

/** Waits for a screen, and gives back the last one looked at either way. */
async function screenWhen(run: Run, holds: (capture: Capture) => boolean, ms: number): Promise<Capture> {
  const end = performance.now() + ms
  let capture = await run.capture()
  while (!holds(capture) && !run.ending && performance.now() < end) {
    await sleep(100)
    capture = await run.capture()
  }

  return capture
}

const says = (text: string | RegExp) => (capture: Capture) => {
  const screen = textOf(capture).join('\n')

  return typeof text === 'string' ? screen.includes(text) : text.test(screen)
}

async function start(name: string): Promise<Run> {
  const run = new Run(path as string, [], { columns: COLUMNS, rows: ROWS, env, cwd: join(scratch, 'work') })
  running.add(run)
  const capture = await screenWhen(run, says(IS_UP), START_MS)
  if (!says(IS_UP)(capture)) {
    print(`${name}, instead`, capture)
    throw new Error(`${name}: its first screen never said ${IS_UP}`)
  }

  return run
}

async function pickXmas(run: Run): Promise<void> {
  // A key pressed before the plugin has loaded finds a palette without it.
  await sleep(2000)
  run.send(PALETTE)
  await sleep(500)
  run.send('clint: xmas')
  const capture = await screenWhen(run, says(XMAS), ANSWER_MS)
  if (!says(XMAS)(capture)) {
    print('the palette', capture)
    throw new Error(`the palette does not offer "${XMAS}": the plugin did not load, or its commands did not`)
  }
  run.send('\r')
}

async function isOff(run: Run, name: string): Promise<void> {
  const isBare = (capture: Capture) => placesOf(capture, snow).length + placesOf(capture, strand).length === 0
  await screenWhen(run, isBare, ANSWER_MS)
  // It has to stay so.
  await sleep(1500)
  const capture = await run.capture()
  say(isBare(capture), `${name}: ${placesOf(capture, snow).length} flakes and ${placesOf(capture, strand).length} cells of the strand`, capture)
}

async function isOn(run: Run, name: string): Promise<void> {
  const isDrawn = (capture: Capture) =>
    placesOf(capture, snow).length >= FEWEST && placesOf(capture, strand).length >= FEWEST && says(IS_UP)(capture)
  const first = await screenWhen(run, isDrawn, ANSWER_MS)
  await sleep(1500)
  const second = await run.capture()
  for (const [index, capture] of [first, second].entries()) {
    const [flakes, lights] = [placesOf(capture, snow).length, placesOf(capture, strand).length]
    say(isDrawn(capture), `${name}, look ${index + 1}: ${flakes} flakes and ${lights} cells of the strand`, capture)
  }
  const isMoved = placesOf(first, snow).join() !== placesOf(second, snow).join()
  say(isMoved, `${name}: the snow ${isMoved ? 'moved' : 'did not move'} in 1.5 s`)
}

async function quit(run: Run, name: string): Promise<void> {
  if (!(await run.quit(['\x03']))) {
    say(false, `${name}: ^C did not end it`, await run.capture())
    run.kill()

    return
  }
  const left = leftOn(run.raw).join(', ') || 'nothing'
  say(run.ending?.code === 0 && left === 'nothing', `${name}: quit with ^C, it exits with ${run.ending?.code} and leaves on ${left}`)
}

const asked = spawnSync(path, ['--version'], { env: { ...env, HOME: scratch }, encoding: 'utf8' })
const version = /(\d+)\.\d+\.\d+/.exec(asked.stdout)
const isFirst = version?.[1] === '1'
process.stdout.write(`OpenCode ${version?.[0] ?? `of no version it tells: ${asked.stdout}${asked.stderr}`}\n`)
try {
  // As the README says to, for each.
  mkdirSync(join(home, '.config', 'opencode'), { recursive: true })
  writeFileSync(
    join(home, '.config', 'opencode', isFirst ? 'tui.json' : 'cli.json'),
    JSON.stringify(isFirst ? { plugin: [PLUGIN] } : { plugins: [PLUGIN] }),
  )

  const session = await start('the first session')
  await isOff(session, 'no scene picked')
  await pickXmas(session)
  await isOn(session, 'xmas, picked in the palette')
  print('xmas in OpenCode', await session.capture())
  await quit(session, 'the first session')

  const next = await start('the next session')
  await isOn(next, 'xmas, kept for the next session')
  await pickXmas(next)
  await isOff(next, 'xmas, turned off again')
  await quit(next, 'the next session')
} catch (error) {
  say(false, error instanceof Error ? error.message : String(error))
} finally {
  for (const run of running) {
    run.kill()
  }
  // OpenCode 2 leaves a server running behind its window.
  if (!isFirst) {
    spawnSync(path, ['service', 'stop'], { env, stdio: 'ignore', timeout: 10_000 })
  }
  await sleep(200)
  rmSync(scratch, { recursive: true, force: true, maxRetries: 5 })
}
process.stdout.write(failures === 0 ? '\nAll of it as it should be.\n' : `\n${failures} not as it should be.\n`)
process.exit(failures === 0 ? 0 : 1)
