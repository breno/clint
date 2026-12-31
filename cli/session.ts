import { spawnSync } from 'node:child_process'
import { appendFileSync, unwatchFile, watchFile } from 'node:fs'

import pty from '@lydell/node-pty'

import { FRAME_MS, resolved } from '../adapters/claude-code/hooks/lib/showing.ts'
import { depthBy } from './ink.ts'
import { isDarkBy, probe, probeOther, withoutLate } from './probe.ts'
import { SIZED_MS, Stage } from './stage.ts'
import { readIdle, readState, statePath } from './state.ts'
import { Wake } from './wake.ts'
import { WRAPPED } from './wrap.ts'

/** How long the terminal has to say where its cursor is before the program starts without it. */
const PROBE_MS = 1000
/** How often the kept scene is looked at for a change made elsewhere. */
const WATCH_MS = 500
/** How long a program told to stop has before it is killed. */
const GRACE_MS = 3000

const FOCUS_OUT = '\x1b[O'

/**
 * One run of a program under the wrapper, on the terminal this process has:
 * the program gets a pseudo-terminal of the same size, its output passes
 * through the stage to the real one, and the keys go straight to it. `ahead`
 * is what was typed for it before this was called.
 */
export async function session(path: string, args: string[], ahead: Buffer = Buffer.alloc(0)): Promise<number> {
  // Node opens its debugger to this machine on SIGUSR1, and a debugger reads every key that passes
  // through here. A listener of clint's own keeps it shut, from before the terminal is asked anything.
  process.on('SIGUSR1', () => {})
  const { stdin, stdout } = process
  // Node makes this stream when it is first read, and reads it itself as it closes stdin. On a
  // terminal that is gone, making it blocks for good: so it is made now, while the terminal is there.
  void process.stderr
  stdin.setRawMode(true)
  // Node's raw mode still turns each line feed written into two characters. The program's
  // bytes must arrive as they are, so that goes too; leaving raw mode brings it back.
  spawnSync('stty', ['-opost'], { stdio: ['inherit', 'ignore', 'ignore'] })
  const probed = await probe(stdin, stdout, PROBE_MS)
  // Asked only where the scene may take the whole screen or the terminal may be GNU screen, which comes with
  // one screen, and only of a terminal that answers.
  const mayBeOnly = Boolean(process.env.STY) || /^screen/.test(process.env.TERM ?? '')
  const other = (readIdle() > 0 || mayBeOnly) && probed.at ? await probeOther(stdin, stdout, PROBE_MS, probed.at) : undefined
  // The color may have come during the second wait.
  const isDark = probed.isDark ?? other?.isDark

  const written: (Uint8Array | string)[] = []
  const stage = new Stage({
    columns: stdout.columns,
    rows: stdout.rows,
    at: probed.at,
    isDark: isDarkBy(process.env, isDark),
    depth: depthBy(process.env),
    hasOther: other?.hasOther,
    isOnly: other?.isOnly,
    isFar: Boolean(process.env.SSH_CONNECTION),
    write: bytes => written.push(bytes),
  })
  const wake = new Wake({
    isCovered: () => stage.isCovered,
    stir: () => act(() => stage.stir()),
    isAnswer: report => stage.isAnswer(report),
  })
  /** Does one thing on the stage, then sends the terminal all it wrote, in one piece. */
  let isNoted = false
  const act = (step: () => void) => {
    const wasCovered = stage.isCovered
    try {
      step()
    } catch (error) {
      note(error)
    }
    if (wasCovered && !stage.isCovered) {
      wake.hold(performance.now())
    }
    if (stage.hasFailed && !isNoted) {
      isNoted = true
      note(stage.failure)
    }
    if (written.length > 0) {
      stdout.write(Buffer.concat(written.splice(0).map(piece => Buffer.from(piece))))
    }
  }

  const child = pty.spawn(path, args, {
    name: process.env.TERM ?? 'xterm-256color',
    cols: stdout.columns,
    rows: stdout.rows,
    cwd: process.cwd(),
    env: { ...process.env, [WRAPPED]: '1' },
    encoding: null,
  })

  let frames: ReturnType<typeof setInterval> | undefined
  let release: ReturnType<typeof setTimeout> | undefined
  let kept = readState()
  /** Starts or stops the frames to suit the scene now kept. */
  const show = () => {
    kept = readState()
    act(() => {
      stage.show(resolved(kept, new Date()))
      stage.idleAfter(readIdle() * 60_000)
    })
    if (kept.scene !== 'off' && !frames) {
      frames = setInterval(() => {
        act(() => {
          // Each frame, so that `auto` changes when its hour comes.
          stage.show(resolved(kept, new Date()))
          stage.tick(performance.now())
        })
      }, FRAME_MS)
    } else if (kept.scene === 'off' && frames) {
      clearInterval(frames)
      frames = undefined
    }
  }
  show()
  watchFile(statePath(), { interval: WATCH_MS }, show)

  /** Sees that held output goes on its way when its wait is over, whether or not more comes. */
  const arm = () => {
    const at = stage.releaseAt
    if (at === undefined || release) {
      return
    }
    release = setTimeout(() => {
      release = undefined
      if ((stage.releaseAt ?? Number.POSITIVE_INFINITY) <= performance.now()) {
        act(() => stage.release(performance.now()))
      }
      arm()
    }, Math.max(1, at - performance.now()))
  }
  child.onData(bytes => {
    act(() => stage.feed(bytes as unknown as Buffer, performance.now()))
    arm()
  })

  /**
   * What is typed goes to the program as the bytes it is: keys, the mouse, a
   * paste. The library takes them so, though it only says it takes text.
   */
  const send = (bytes: Buffer) => child.write(bytes as unknown as string)
  const pass = (bytes: Buffer) => {
    if (stage.stream.tellsFocus) {
      // The terminal says so when the window goes to the background; anything else means it is back.
      const isFocused = bytes.toString('latin1') !== FOCUS_OUT
      act(() => stage.focus(isFocused))
    }
    const passed = wake.sift(bytes, performance.now())
    if (passed.length > 0) {
      send(passed)
    }
  }
  // The answers to the second time of asking may be late as well.
  const typed = withoutLate({ ...(other ?? probed), isDark }, pass, other !== undefined, () => stage.stream.isColorAsked())
  // What came in before and during the wait goes first. It may end in an answer cut short.
  typed(Buffer.concat([ahead, probed.typed, ...(other ? [other.typed] : [])]))
  stdin.on('data', typed)
  stdin.resume()

  let settled: ReturnType<typeof setTimeout> | undefined
  const resized = () => {
    act(() => stage.resize(stdout.columns, stdout.rows, performance.now()))
    // With no scene on, no frame comes to write the screen again.
    clearTimeout(settled)
    settled = setTimeout(() => act(() => stage.tick(performance.now())), SIZED_MS + FRAME_MS)
    try {
      child.resize(stdout.columns, stdout.rows)
    } catch (error) {
      note(error)
    }
  }
  stdout.on('resize', resized)
  // A window that closed takes the terminal with it; the program is told by its own hangup.
  // These two stay to the end: what is written on the way out fails on such a terminal too.
  const gone = () => {}
  stdout.on('error', gone)
  stdin.on('error', gone)

  /** This process was told to go: tell the program, and see that it does. */
  let isDying = false
  const stop = (signal: NodeJS.Signals) => {
    try {
      child.kill(signal)
    } catch {
      // Gone already.
    }
    if (signal !== 'SIGINT') {
      isDying = true
      setTimeout(() => child.kill('SIGKILL'), GRACE_MS).unref()
    }
  }
  const signals: NodeJS.Signals[] = ['SIGINT', 'SIGTERM', 'SIGHUP', 'SIGQUIT']
  for (const signal of signals) {
    process.on(signal, stop)
  }

  /** Leaves the terminal as the program alone left it, and as a shell expects it. */
  const leave = (isCrash: boolean) => {
    clearInterval(frames)
    clearTimeout(release)
    clearTimeout(settled)
    unwatchFile(statePath(), show)
    stdin.off('data', typed)
    stdout.off('resize', resized)
    for (const signal of signals) {
      process.off(signal, stop)
    }
    act(() => {
      stage.release(performance.now())
      stage.clear()
    })
    if (isCrash) {
      // The program could not turn off what it turned on.
      stdout.write(stage.stream.leftovers())
    }
    stdin.setRawMode(false)
    stdin.pause()
  }
  const crashed = (error: unknown) => {
    leave(true)
    try {
      child.kill('SIGHUP')
    } catch {
      // Gone already.
    }
    process.stderr.write(`clint: ${error instanceof Error ? (error.stack ?? error.message) : String(error)}\n`)
    process.exit(1)
  }
  process.on('uncaughtException', crashed)

  return new Promise(resolve => {
    child.onExit(({ exitCode, signal }) => {
      process.off('uncaughtException', crashed)
      leave(isDying || Boolean(signal))
      resolve(signal ? 128 + signal : exitCode)
    })
  })
}

/** Keeps a line on what went wrong, for whoever asked: `CLINT_DEBUG` names the file. */
function note(error: unknown): void {
  const path = process.env.CLINT_DEBUG
  if (path) {
    try {
      appendFileSync(path, `${new Date().toISOString()} ${error instanceof Error ? error.stack : String(error)}\n`)
    } catch {
      // Nowhere to say it.
    }
  }
}
