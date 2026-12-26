import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { cpus, release, tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { describe } from '../../adapters/claude-code/hooks/lib/showing.ts'
import type { Showing } from '../../adapters/claude-code/hooks/lib/showing.ts'
import { pathOf } from '../wrap.ts'
import { ANSWER_MS, choose, pick, plugged, says, screenWhen } from './plugged.ts'
import { Run, envOf, sleep } from './screen.ts'
import { COLUMNS, familyOf, lookOf, usedBetween } from './used.ts'
import type { Look } from './used.ts'

/**
 * Measures what a scene costs, as a share of one processor core and in memory.
 * The README's figures come from here. There are two ways a scene is drawn:
 *
 * - By `clint wrap`, around a program that sits still. No agent is needed for
 *   it: the wrapper does the same work whichever program is inside. Only the
 *   wrapper is counted.
 * - By the program itself, through clint's plugin. Then the whole program is
 *   counted, and what a scene costs is the difference from no scene. OpenCode
 *   is run for it here. Claude Code draws for a signed-in person only, so a
 *   session of theirs is measured by its process number. Go by the processor
 *   here: the memory of one same program differs by hundreds of MB from run to
 *   run, which hides what a scene holds.
 */

const USAGE = `Usage: node cli/dev/cost.ts [seconds] [command [args...]]     clint wrap, with no scene and with three
       node cli/dev/cost.ts opencode [seconds] [command]      OpenCode with clint's plugin, the same
       node cli/dev/cost.ts pid <number> [seconds]            a program that is running already

  seconds   how long to measure each for: 60, and no less than 10
  command   for clint wrap, a program to wrap in place of the still one, as it is when not signed in:
            what it draws by itself is then passed on by the wrapper, and counted.
            For OpenCode, which one to run: opencode. It gets an empty home, and is not signed in.
            Its first start there is long, so all of it takes about a quarter of an hour
  number    the program's process number. All that it started is counted with it

What a scene costs in a live Claude Code session: type \`!echo $PPID\` there for its number. In another
window, run this with that number, and go back to the session within 8 seconds, since a scene rests
while its window is in the background. Do it with the scene off, then on, and take the difference.
`

const CLINT = fileURLToPath(new URL('../bin/clint', import.meta.url))
/** A program that clears its screen and then does nothing. */
const STILL = ['sh', '-c', 'printf "\\033[2J\\033[H"; while :; do sleep 60; done']
/** The start is left out: what a program costs to start is not what a scene costs. */
const SETTLE_MS = 8000
/** OpenCode goes on for half a minute after its first screen is up. */
const OPENCODE_SETTLE_MS = 40_000
/** In an empty home it first fetches packages of its own, which took two minutes of a whole core here. */
const FETCH_MS = 600_000
/** Less than this share of a core over ten seconds, and it is done. */
const QUIET = 0.05

type Case = Showing & { columns: number; rows: number }

const [OFF, XMAS, CHATSUBO] = [
  { scene: 'off', fall: 'normal' },
  { scene: 'xmas', fall: 'normal' },
  { scene: 'chatsubo', fall: 'heavy' },
] as const
const [SMALL, LARGE] = [
  { columns: 120, rows: 40 },
  { columns: 200, rows: 60 },
]

const WRAPPED: Case[] = [{ ...OFF, ...SMALL }, { ...XMAS, ...SMALL }, { ...CHATSUBO, ...SMALL }, { ...CHATSUBO, ...LARGE }]
/** Each scene at both sizes, one after the other: OpenCode keeps the scene for its next session. */
const PLUGGED: Case[] = [OFF, XMAS, CHATSUBO].flatMap(showing => [SMALL, LARGE].map(size => ({ ...showing, ...size })))

/**
 * Every process there is. macOS counts processor time in hundredths of a second.
 * Linux counts whole seconds, so measure for longer there.
 */
function look(): Look {
  // In some languages `ps` writes a comma for the point.
  return lookOf(execFileSync('ps', COLUMNS, { encoding: 'utf8', env: { ...process.env, LC_ALL: 'C' } }))
}

/** What a process uses from now on, alone or with all that it started, in words. */
async function usedBy(pid: number, seconds: number, isWhole: boolean): Promise<string> {
  const before = look()
  const start = performance.now()
  if (!before.has(pid)) {
    throw new Error(`process ${pid} is not running`)
  }
  await sleep(seconds * 1000)
  const after = look()
  const elapsed = (performance.now() - start) / 1000
  if (!after.has(pid)) {
    throw new Error(`process ${pid} ended before it was measured`)
  }
  const pids = isWhole ? familyOf(after, pid) : [pid]
  const used = usedBetween(before, after, pids)

  return [
    `${((100 * used.seconds) / elapsed).toFixed(2)}% of one core`.padEnd(22),
    `${Math.round(used.megabytes)} MB`.padEnd(8),
    isWhole ? `${pids.length} process${pids.length === 1 ? '' : 'es'}`.padEnd(13) : '',
  ].join('')
}

/** A line for one case: what a program on a terminal of ours uses, and how much it draws. */
async function lineOf({ scene, fall, columns, rows }: Case, run: Run, seconds: number, isWhole: boolean): Promise<string> {
  const drawn = run.raw.length
  const used = await usedBy(run.pid, seconds, isWhole)

  return [
    (scene === 'off' ? scene : `${scene} ${fall}`).padEnd(16),
    `${columns}x${rows}`.padEnd(8),
    used,
    `${((run.raw.length - drawn) / seconds / 1000).toFixed(1)} kB/s drawn`,
  ].join('')
}

async function inWrapper(one: Case, home: string, seconds: number, program: string[]): Promise<string> {
  const env = envOf(home)
  mkdirSync(home, { recursive: true })
  const { status, stderr } = spawnSync(CLINT, ['scene', one.scene, ...(one.scene === 'off' ? [] : [one.fall])], { env, encoding: 'utf8' })
  if (status !== 0) {
    throw new Error(`clint scene ${one.scene}: ${stderr}`)
  }

  const run = new Run(CLINT, ['wrap', ...program], { ...one, env, cwd: home })
  try {
    await sleep(SETTLE_MS)

    return await lineOf(one, run, seconds, false)
  } finally {
    if (!run.ending) {
      process.kill(run.pid, 'SIGTERM')
    }
    if (!(await run.until(() => run.ending !== undefined, 2000))) {
      run.kill()
    }
  }
}

/** One session after another in one home, since at once they would slow each other down. */
async function inOpenCode(path: string, scratch: string, seconds: number): Promise<void> {
  const opencode = plugged(path, scratch)
  say(`OpenCode ${opencode.version}`)
  try {
    const first = await opencode.start('the first session', 120, 40)
    await quiet(first.pid)
    await first.quit(['\x03'])

    let showing: Showing = OFF
    for (const one of PLUGGED) {
      const run = await opencode.start('OpenCode', one.columns, one.rows)
      if (one.scene !== showing.scene) {
        await show(run, one)
        showing = one
      }
      await sleep(OPENCODE_SETTLE_MS)
      say(await lineOf(one, run, seconds, true))
      await run.quit(['\x03'])
    }
  } finally {
    opencode.stop()
  }
}

/** Waits until a program does next to nothing. */
async function quiet(pid: number): Promise<void> {
  const end = performance.now() + FETCH_MS
  for (let before = look(); performance.now() < end; ) {
    await sleep(10_000)
    const after = look()
    if (usedBetween(before, after, familyOf(after, pid)).seconds < 10 * QUIET) {
      return
    }
    before = after
  }
  throw new Error('OpenCode never came to rest')
}

/** Picks a scene where another one shows, or none. */
async function show(run: Run, { scene, fall }: Showing): Promise<void> {
  await pick(run, `clint: ${scene}`, `clint: ${scene} on or off`)
  if (fall !== 'normal') {
    await pick(run, 'clint: choose', 'clint: choose a scene')
    await choose(run, fall, `a ${fall} fall`)
  }
  // It says so for a moment.
  const said = says(describe({ scene, fall }))
  if (!said(await screenWhen(run, said, ANSWER_MS))) {
    throw new Error(`OpenCode never said "${describe({ scene, fall })}"`)
  }
}

/** How long to measure for, or how to ask, if that is no time to measure for. */
function secondsOf(word = '60'): number {
  if (!(Number(word) >= 10)) {
    throw new Error(USAGE)
  }

  return Number(word)
}

const say = (line: string) => process.stdout.write(`${line}\n`)
const heading = (seconds: number, what: string) =>
  say(`${cpus()[0]?.model ?? 'unknown processor'}, ${process.platform} ${release()}, Node ${process.version}, ${seconds} s${what}`)

async function main([first, ...rest]: string[], scratch: string): Promise<void> {
  if (first === 'pid') {
    const [pid, seconds] = [Number(rest[0]), secondsOf(rest[1])]
    if (!(pid > 0)) {
      throw new Error(USAGE)
    }
    heading(seconds, ` of process ${pid} and all that it started`)
    await sleep(SETTLE_MS)
    say(await usedBy(pid, seconds, true))
  } else if (first === 'opencode') {
    const seconds = secondsOf(rest[0])
    const path = pathOf(rest[1] ?? 'opencode')
    if (!path) {
      throw new Error(`${rest[1] ?? 'opencode'} is not installed`)
    }
    heading(seconds, ' each')
    await inOpenCode(path, scratch, seconds)
  } else {
    const seconds = secondsOf(first)
    heading(seconds, ` each${rest.length > 0 ? `, around ${rest.join(' ')}` : ''}`)
    const program = rest.length > 0 ? rest : STILL
    say((await Promise.all(WRAPPED.map((one, index) => inWrapper(one, join(scratch, String(index)), seconds, program)))).join('\n'))
  }
}

const scratch = mkdtempSync(join(tmpdir(), 'clint-cost-'))
try {
  await main(process.argv.slice(2), scratch)
} catch (error) {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`)
  process.exitCode = 1
} finally {
  rmSync(scratch, { recursive: true, force: true, maxRetries: 5 })
}
