import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { FRAME_MS, stripOf } from '../../adapters/claude-code/hooks/lib/showing.ts'
import { pathOf } from '../wrap.ts'
import { marksOf } from './judge.ts'
import { ANSWER_MS, IS_UP, pick, plugged, says, screenWhen } from './plugged.ts'
import { leftOn, print, sleep } from './screen.ts'
import type { Capture, Run } from './screen.ts'

/**
 * Checks the plugin in OpenCode itself, 1 or 2: `node cli/dev/opencode.ts
 * <command>`. In an empty home whose config names the plugin's folder, it
 * looks for the scene's cells on OpenCode's first screen, before a scene is
 * picked, after, in the next session, and once it is off again. It exits with
 * 1 if anything was not as it should be.
 */

const [COLUMNS, ROWS] = [100, 30]
/** Fewer flakes than this on a whole screen is no snow, and fewer lights no strand. */
const FEWEST = 5

const command = process.argv[2]
const path = command === undefined ? undefined : pathOf(command)
if (!path) {
  process.stdout.write(`FAIL  ${command ?? 'no command was named, or it'} is not installed\n`)
  process.exit(1)
}

const scratch = mkdtempSync(join(process.env.RUNNER_TEMP || tmpdir(), 'clint-opencode-'))
const opencode = plugged(path, scratch)
const start = (name: string) => opencode.start(name, COLUMNS, ROWS)
const pickXmas = (run: Run) => pick(run, 'clint: xmas', 'clint: xmas on or off')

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

process.stdout.write(`OpenCode ${opencode.version}\n`)
try {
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
  opencode.stop()
  await sleep(200)
  rmSync(scratch, { recursive: true, force: true, maxRetries: 5 })
}
process.stdout.write(failures === 0 ? '\nAll of it as it should be.\n' : `\n${failures} not as it should be.\n`)
process.exit(failures === 0 ? 0 : 1)
