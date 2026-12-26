import { execFileSync, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { cpus, release, tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { Run, envOf, sleep } from './screen.ts'

/**
 * Measures what a scene costs under `clint wrap`: the wrapper's share of one
 * processor core, the memory it holds and how much it draws, around a program
 * that sits still. The README's figure comes from these four cases. They run
 * at once, each in a home folder of its own, and each gets a line. No agent is
 * needed for it: the wrapper does the same work whichever program is inside.
 */

const USAGE = `Usage: node cli/dev/cost.ts [seconds] [command [args...]]

  seconds   how long to measure for: 60, and no less than 10
  command   a program to wrap in place of the still one, as it is when not signed in:
            what it draws by itself is then passed on by the wrapper, and counted
`

const CLINT = fileURLToPath(new URL('../bin/clint', import.meta.url))
/** A program that clears its screen and then does nothing. */
const STILL = ['sh', '-c', 'printf "\\033[2J\\033[H"; while :; do sleep 60; done']
/** The wrapper starting up is left out: what it costs to start is not what a scene costs. */
const SETTLE_MS = 8000

type Case = { words: string[]; columns: number; rows: number }

const CASES: Case[] = [
  { words: ['off'], columns: 120, rows: 40 },
  { words: ['xmas', 'normal'], columns: 120, rows: 40 },
  { words: ['chatsubo', 'heavy'], columns: 120, rows: 40 },
  { words: ['chatsubo', 'heavy'], columns: 200, rows: 60 },
]

/**
 * The processor time a process has used, in seconds, and the memory it holds, in MB.
 * macOS counts the time in hundredths of a second. Linux counts whole seconds, so measure for longer there.
 */
function used(pid: number): { seconds: number; megabytes: number } {
  const said = execFileSync('ps', ['-o', 'cputime=', '-o', 'rss=', '-p', String(pid)], { encoding: 'utf8' })
  const [time = '', kilobytes = ''] = said.trim().split(/\s+/)
  const seconds = time.split(':').reduce((sum, part) => sum * 60 + Number(part), 0)

  return { seconds, megabytes: Number(kilobytes) / 1024 }
}

const [first, ...rest] = process.argv.slice(2)
const seconds = Number(first ?? 60)
const program = rest.length > 0 ? rest : STILL
if (!(seconds >= 10)) {
  process.stderr.write(USAGE)
  process.exit(2)
}

async function measure({ words, columns, rows }: Case, home: string): Promise<string> {
  const env = envOf(home)
  mkdirSync(home, { recursive: true })
  const { status, stderr } = spawnSync(CLINT, ['scene', ...words], { env, encoding: 'utf8' })
  if (status !== 0) {
    throw new Error(`clint scene ${words.join(' ')}: ${stderr}`)
  }

  const run = new Run(CLINT, ['wrap', ...program], { columns, rows, env, cwd: home })
  try {
    await sleep(SETTLE_MS)
    const before = used(run.pid)
    const drawn = run.raw.length
    const start = performance.now()
    await sleep(seconds * 1000)
    const after = used(run.pid)
    const elapsed = (performance.now() - start) / 1000

    return [
      words.join(' ').padEnd(16),
      `${columns}x${rows}`.padEnd(8),
      `${((100 * (after.seconds - before.seconds)) / elapsed).toFixed(2)}% of one core`.padEnd(22),
      `${Math.round(after.megabytes)} MB`.padEnd(8),
      `${((run.raw.length - drawn) / elapsed / 1000).toFixed(1)} kB/s drawn`,
    ].join('')
  } finally {
    if (!run.ending) {
      process.kill(run.pid, 'SIGTERM')
    }
    if (!(await run.until(() => run.ending !== undefined, 2000))) {
      run.kill()
    }
  }
}

const scratch = mkdtempSync(join(tmpdir(), 'clint-cost-'))
try {
  process.stdout.write(`${cpus()[0]?.model ?? 'unknown processor'}, ${process.platform} ${release()}, Node ${process.version}, ${seconds} s each${rest.length > 0 ? `, around ${rest.join(' ')}` : ''}\n`)
  const lines = await Promise.all(CASES.map((one, index) => measure(one, join(scratch, String(index)))))
  process.stdout.write(`${lines.join('\n')}\n`)
} finally {
  rmSync(scratch, { recursive: true, force: true, maxRetries: 5 })
}
