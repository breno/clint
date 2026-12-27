import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { parseArgs } from 'node:util'

import type { Showing } from '../../adapters/claude-code/hooks/lib/showing.ts'
import { pathOf } from '../wrap.ts'
import { judge, marksOf, ownOf, placesOf } from './judge.ts'
import type { Own, Verdict } from './judge.ts'
import { Run, envOf, leftOn, print, shown, sleep, textOf } from './screen.ts'
import type { Capture } from './screen.ts'

/**
 * Checks clint against a real program: runs it alone, then under `clint wrap`
 * with no scene and with two, and holds the screens against each other cell by
 * cell. Everything it finds goes to the output, and it exits with 1 if
 * anything was not as it should be.
 *
 * The program is the real one, in a home of its own. On a desktop it can still
 * open a browser: Cursor/Grok Build did, to sign in, when it could not reach
 * its servers.
 */

const USAGE = `Usage: node cli/dev/check.ts [options] -- <command> [args...]

  --expect <regex>   what the program's screen says once it is up; it must show
  --quit <keys>      the keys that end it, with commas between: ^C,^D or /exit\\r
  --size <CxR>       the size of the terminal (100x30)
  --look             only show the program's own screen, and how it ends
`

const CLINT = fileURLToPath(new URL('../bin/clint', import.meta.url))
/** How long a program has to get its first screen up. */
const START_MS = 45_000
/** A screen that has not changed for this long is up. One that never rests is taken as it is after a while. */
const STILL_MS = 1500
const RESTLESS_MS = 8000
/** How far apart the two looks are that must find the scene moved. */
const MOVE_MS = 1500
/** "Within about a second": the wrapper looks every half, and then has to draw. */
const CLEAR_MS = 1500
/** Fewer drops than this on a whole screen is no scene at its heaviest. */
const FEWEST = 10

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    expect: { type: 'string' },
    quit: { type: 'string', default: '^C' },
    size: { type: 'string', default: '100x30' },
    look: { type: 'boolean', default: false },
  },
})
const [command, ...args] = positionals
const [columns = 0, rows = 0] = values.size.split('x').map(Number)
const path = command === undefined ? undefined : pathOf(command)
if (command === undefined || !(columns > 0 && rows > 0) || (!values.expect && !values.look)) {
  process.stderr.write(USAGE)
  process.exit(2)
}
if (!path) {
  process.stdout.write(`FAIL  ${command} is not installed\n`)
  process.exit(1)
}
const expected = new RegExp(values.expect ?? '\\S')
const keys = values.quit
  .split(',')
  .map(key => key.replace(/\^([A-Z[])/g, (_, at: string) => String.fromCharCode(at.charCodeAt(0) & 31)).replace(/\\r/g, '\r'))

/** The program's home is a folder of its own, and the same path each time, since a program may show it. */
const scratch = mkdtempSync(join(process.env.RUNNER_TEMP || tmpdir(), 'clint-check-'))
const home = join(scratch, 'home')
const work = join(scratch, 'work')
const env = envOf(home)
const running = new Set<Run>()

let failures = 0
function say(isFine: boolean, line: string): boolean {
  failures += isFine ? 0 : 1
  process.stdout.write(`${isFine ? 'ok  ' : 'FAIL'}  ${line}\n`)

  return isFine
}

/** Starts the program as if for the first time: an empty home, and nothing kept but the scene. */
function start(isWrapped: boolean, showing: Showing): Run {
  rmSync(home, { recursive: true, force: true, maxRetries: 5 })
  rmSync(work, { recursive: true, force: true, maxRetries: 5 })
  mkdirSync(home, { recursive: true })
  scene(showing)
  const options = { columns, rows, env, cwd: work }
  const run = isWrapped ? new Run(CLINT, ['wrap', command as string, ...args], options) : new Run(path as string, args, options)
  running.add(run)

  return run
}

/**
 * Picks the scene as a person does, with the command. That goes for no scene too: `clint scene off`
 * is what keeps the picker of a first `clint wrap` shut, so that the program is seen alone.
 */
function scene({ scene, fall }: Showing): void {
  const { status, stderr } = spawnSync(CLINT, ['scene', scene, fall], { env, encoding: 'utf8' })
  if (status !== 0) {
    throw new Error(`clint scene ${scene} ${fall} failed: ${stderr}`)
  }
}

/** Waits for the program's screen to be up. A program that ended, or never showed it, is a failure. */
async function isUp(run: Run, name: string, isStill: boolean): Promise<boolean> {
  const has = async () => expected.test(textOf(await run.capture()).join('\n'))
  const end = performance.now() + START_MS
  while (!(await has())) {
    if (run.ending || performance.now() > end) {
      const { ending } = run
      const how = ending ? `it ended with ${ending.code}, signal ${ending.signal}` : `not in ${START_MS / 1000} s`
      say(false, `${name}: its screen never said ${expected}: ${how}`)
      print(`${name}, instead`, await run.capture())
      process.stdout.write(`the last it wrote: ${shown(run.raw.slice(-600))}\n`)

      return false
    }
    await sleep(50)
  }
  if (!isStill) {
    return true
  }
  const [from, before] = [performance.now(), { screen: '', since: performance.now() }]
  while (performance.now() - from < RESTLESS_MS && performance.now() - before.since < STILL_MS) {
    const screen = JSON.stringify(await run.capture())
    if (screen !== before.screen) {
      before.screen = screen
      before.since = performance.now()
    }
    await sleep(100)
  }

  return !run.ending || say(false, `${name}: it ended by itself with ${run.ending.code}`)
}

/** Everything about a verdict that explains a failure. */
function explain(own: Own, capture: Capture, odd: Verdict['odd']): void {
  for (const { x, y, is, was } of odd.slice(0, 30)) {
    process.stdout.write(`      ${x},${y} is ${JSON.stringify(is)}, alone ${JSON.stringify(was)}\n`)
  }
  print('the program alone', { ...capture, cells: own.seen.map(there => there[0] as Capture['cells'][number]), cursor: [...own.cursors].join(' or ') })
  print('under clint', capture)
}

function sameAsAlone(own: Own, capture: Capture, name: string): void {
  const { compared, odd } = judge(own, capture, new Set())
  const isFine = say(odd.length === 0, `${name}: ${compared} cells compared, ${odd.length} differ`)
  const isPlaced = say(own.cursors.has(capture.cursor), `${name}: the cursor is as it is alone (${capture.cursor})`)
  if (!isFine || !isPlaced) {
    explain(own, capture, odd)
  }
}

/** Looks twice at a run with a scene on, and says whether all of it is where it should be, and moves. */
async function fallsAround(own: Own, run: Run, showing: Showing, name: string): Promise<void> {
  const marks = marksOf(showing, columns, rows)
  const look = async () => {
    const capture = await run.capture()

    return { capture, verdict: judge(own, capture, marks) }
  }
  // The scene before this one has to go, and this one to come.
  let first = await look()
  const end = performance.now() + 8000
  while ((first.verdict.drops.length < FEWEST || first.verdict.strays.length > 0) && performance.now() < end) {
    await sleep(100)
    first = await look()
  }
  // A drop beside text the program has only just written goes with the wrapper's next frames.
  const soon = performance.now() + CLEAR_MS
  while (first.verdict.touching.length > 0 && performance.now() < soon) {
    await sleep(100)
    first = await look()
  }
  await sleep(MOVE_MS)
  const second = await look()
  for (const [index, { capture, verdict }] of [first, second].entries()) {
    const { compared, odd, drops, strays, touching } = verdict
    const isFine = drops.length >= FEWEST && strays.length === 0 && touching.length === 0
    say(
      isFine,
      `${name}, look ${index + 1}: ${compared} cells compared, ${odd.length} differ: ${drops.length} the scene's in blank cells, ` +
        `${strays.length} anything else; ${touching.length} within two cells of text`,
    )
    if (!isFine) {
      explain(own, capture, [...strays, ...touching])
    }
  }
  const isPlaced = own.cursors.has(second.capture.cursor)
  say(isPlaced, `${name}: the cursor is as it is alone (${second.capture.cursor})`)
  const [one, other] = [placesOf(first.verdict), placesOf(second.verdict)]
  say(one !== other, `${name}: it ${one === other ? 'did not move' : 'moved'} in ${MOVE_MS / 1000} s`)
}

/** Ends a run with the keys, and gives back what it left. */
async function ended(run: Run, name: string): Promise<{ code: string; left: string; screen: Capture } | undefined> {
  if (!(await run.quit(keys))) {
    say(false, `${name}: ${values.quit} did not end it`)
    print(`${name}, still running`, await run.capture())
    run.kill()

    return undefined
  }
  const { code, signal } = run.ending ?? { code: -1, signal: 0 }

  return {
    code: signal ? `signal ${signal}` : String(code),
    left: leftOn(run.raw).join(', ') || 'nothing',
    screen: await run.capture(),
  }
}

type End = NonNullable<Awaited<ReturnType<typeof ended>>>

function endsAlike(alone: End[], under: End | undefined, run: Run, name: string): void {
  if (!under) {
    return
  }
  const codes = new Set(alone.map(({ code }) => code))
  say(codes.has(under.code), `${name}: quit with ${values.quit}, it exits with ${under.code}; alone with ${[...codes].join(' or ')}`)
  const lefts = new Set(alone.map(({ left }) => left))
  const isTidy = say(lefts.has(under.left), `${name}: left on in the terminal: ${under.left}; alone: ${[...lefts].join(' or ')}`)
  process.stdout.write(`      the last it wrote: ${shown(run.raw.slice(-160))}\n`)
  if (!isTidy) {
    process.stdout.write(`      and before that: ${shown(run.raw.slice(-2000, -160))}\n`)
  }
  sameAsAlone(ownOf(alone.map(({ screen }) => screen)), under.screen, `${name}, once it has quit`)
}

async function check(): Promise<void> {
  const off: Showing = { scene: 'off', fall: 'heavy' }
  const captures: Capture[] = []
  const ends: End[] = []
  // Twice alone, four looks each time: whatever changes between them is the program's own doing.
  for (const name of ['alone', 'alone again']) {
    const run = start(false, off)
    if (!(await isUp(run, name, true))) {
      return
    }
    for (let look = 0; look < 4; look++) {
      captures.push(await run.capture())
      await sleep(500)
    }
    if (name === 'alone') {
      print(`${command} alone`, captures.at(-1) as Capture)
    }
    const end = await ended(run, name)
    if (!end) {
      return
    }
    ends.push(end)
    if (values.look) {
      print(`it exits with ${end.code}, leaves on ${end.left}, and this on the screen`, end.screen)

      return
    }
  }
  const own = ownOf(captures)
  const written = own.seen.filter(there => there.some(({ glyph }) => glyph.trim() !== '')).length
  process.stdout.write(
    `      alone, over 2 runs and 8 looks: ${own.seen.length} cells, ${written} written on, ${own.moving} that changed between looks\n`,
  )

  const switched = start(true, off)
  if (!(await isUp(switched, 'wrapped, scene off', true))) {
    return
  }
  sameAsAlone(own, await switched.capture(), 'wrapped, scene off')
  const chatsubo: Showing = { scene: 'chatsubo', fall: 'heavy' }
  const winter: Showing = { scene: 'winter', fall: 'heavy' }
  for (const showing of [chatsubo, winter]) {
    scene(showing)
    await fallsAround(own, switched, showing, `${showing.scene} heavy, picked while it runs`)
  }
  const from = performance.now()
  scene(off)
  let last = judge(own, await switched.capture(), new Set())
  while (last.odd.length > 0 && performance.now() - from < 5000) {
    await sleep(20)
    last = judge(own, await switched.capture(), new Set())
  }
  const took = Math.round(performance.now() - from)
  const isGone = last.odd.length === 0 && took <= CLEAR_MS
  say(isGone, `scene off, written while it runs: ${last.odd.length} cells differ ${took} ms after the command was given`)
  if (!isGone) {
    explain(own, await switched.capture(), last.odd)
  }
  endsAlike(ends, await ended(switched, 'wrapped, scene off'), switched, 'wrapped, scene off')

  for (const showing of [chatsubo, winter]) {
    const name = `${showing.scene} heavy, on from the start`
    const run = start(true, showing)
    if (!(await isUp(run, name, false))) {
      return
    }
    await fallsAround(own, run, showing, name)
    endsAlike(ends, await ended(run, name), run, name)
  }
}

try {
  await check()
} catch (error) {
  say(false, error instanceof Error ? (error.stack ?? error.message) : String(error))
} finally {
  for (const run of running) {
    run.kill()
  }
  await sleep(200)
  rmSync(scratch, { recursive: true, force: true, maxRetries: 5 })
}
process.stdout.write(failures === 0 ? (values.look ? '' : '\nAll of it as it should be.\n') : `\n${failures} not as it should be.\n`)
process.exit(failures === 0 ? 0 : 1)
