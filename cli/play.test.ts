import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { fileURLToPath } from 'node:url'

import pty from '@lydell/node-pty'
import type { Terminal } from '@xterm/headless'

import { stripRowsOf } from '../adapters/claude-code/hooks/lib/showing.ts'
import { NAMES, SCENES } from '../adapters/claude-code/hooks/scenes.ts'
import { leftOn } from './dev/screen.ts'
import { HINT_MS, WORD_MS, frameOf } from './play.ts'
import type { Moment } from './play.ts'
import { picture, screen, terminalOf, type } from './rig.ts'

/** `clint play`: its frames as they are composed, and the command itself on a pseudo-terminal. */

const REPO = fileURLToPath(new URL('..', import.meta.url))
const CLINT = join(REPO, 'cli', 'clint.ts')
const [NAME = 'xmas'] = NAMES
const HINT = /any key ends it/

const scratch = mkdtempSync(join(tmpdir(), 'clint-play-'))
const running = new Set<{ kill(signal?: string): void }>()
after(() => {
  for (const child of running) {
    child.kill('SIGKILL')
  }
  rmSync(scratch, { recursive: true, force: true })
})

const moment = (more: Partial<Moment> = {}): Moment => ({
  scene: NAME,
  fall: 'heavy',
  columns: 80,
  rows: 24,
  ms: 0,
  isDark: true,
  depth: 'true',
  ...more,
})
const plain = (rows: string[]): string[] => rows.map(row => row.replace(/\x1b\[[\d;]*m/g, ''))
const blank = (row: string | undefined): boolean => (row ?? '').trim() === ''

test('a frame of any scene fills the window and no more, whatever its size', () => {
  for (const scene of NAMES) {
    for (const [columns, rows] of [[80, 24], [200, 60], [20, 5], [3, 2], [1, 1]] as const) {
      const frame = plain(frameOf(moment({ scene, columns, rows, ms: 4000 })))

      assert.equal(frame.length, rows)
      assert.deepEqual([...new Set(frame.map(row => [...row].length))], [columns], `${scene} ${columns}x${rows}`)
    }
    assert.deepEqual(frameOf(moment({ scene, columns: 0, rows: 0 })), [])
  }
})

test('each scene shows its backdrop, its strip above the prompt, and a word above that', () => {
  for (const scene of NAMES) {
    const { doing, strip } = SCENES[scene]
    const rows = 24
    const promptAt = rows - 2
    const bandAt = promptAt - stripRowsOf(scene)
    const times = [0, 1, 2, 3].map(step => step * WORD_MS)
    const frames = times.map(ms => plain(frameOf(moment({ scene, rows, ms }))))

    assert.ok(frames.some(frame => frame.slice(0, bandAt - 1).some(row => !blank(row))), `${scene}: the backdrop`)
    for (const [step, frame] of frames.entries()) {
      assert.match(frame[promptAt] ?? '', /^> /, scene)
      if (doing.length > 0) {
        assert.ok(frame[bandAt - 1]?.startsWith(`* ${doing[step % doing.length]}\u2026 `), `${scene}: word ${step}`)
      }
    }
    if (strip) {
      assert.ok(frames.some(frame => frame.slice(bandAt, promptAt).some(row => !blank(row))), `${scene}: the strip`)
    }
  }
})

test('the hint is there for the first seconds, and then gone', () => {
  assert.match(plain(frameOf(moment({ ms: HINT_MS - 1 }))).at(-1) ?? '', HINT)
  assert.doesNotMatch(plain(frameOf(moment({ ms: HINT_MS }))).join('\n'), HINT)
})

test('a frame is the same each time, moves on, and is drawn in the colors the terminal takes', () => {
  assert.deepEqual(frameOf(moment({ ms: 4000 })), frameOf(moment({ ms: 4000 })))
  assert.notDeepEqual(frameOf(moment({ ms: 4000 })), frameOf(moment({ ms: 9000 })))
  assert.match(frameOf(moment()).join(''), /38;2;/)
  assert.doesNotMatch(frameOf(moment({ depth: '256' })).join(''), /38;2;/)
  assert.doesNotMatch(frameOf(moment({ depth: 'none' })).join(''), /38;/)
})

type Run = {
  terminal: Terminal
  /** Everything the terminal was sent, a character a byte. */
  raw: () => string
  child: ReturnType<typeof pty.spawn>
  /** Its exit code, once it has one. */
  exit: Promise<number>
}

/** A folder for a run: its home, and what its shell writes down. */
function folder(name: string): string {
  const path = join(scratch, name)
  mkdirSync(path)

  return path
}

const envOf = (home: string) => ({
  HOME: home,
  XDG_CONFIG_HOME: join(home, '.config'),
  CLAUDE_CONFIG_DIR: join(home, '.claude'),
  PATH: '/usr/bin:/bin',
  TERM: 'xterm-256color',
  COLORTERM: 'truecolor',
})

function start(home: string, command: string, args: string[], answers = true): Run {
  const terminal = terminalOf(60, 16)
  const child = pty.spawn(command, args, { cols: 60, rows: 16, cwd: home, env: envOf(home), encoding: null })
  running.add(child)
  let raw = ''
  terminal.onData(answer => answers && child.write(answer))
  terminal.parser.registerOscHandler(11, () => {
    if (answers) {
      child.write('\x1b]11;rgb:1010/1010/2020\x1b\\')
    }

    return true
  })
  child.onData(bytes => {
    raw += Buffer.from(bytes).toString('latin1')
    type(terminal, bytes as unknown as Uint8Array)
  })
  const exit = new Promise<number>(resolve => {
    child.onExit(({ exitCode }) => {
      running.delete(child)
      // What is still in the pipe comes after the exit is known.
      setTimeout(() => resolve(exitCode), 50)
    })
  })

  return { terminal, raw: () => raw, child, exit }
}

async function until(holds: () => boolean, what: string, ms = 5000): Promise<void> {
  const end = Date.now() + ms
  while (!holds()) {
    assert.ok(Date.now() < end, `never happened: ${what}`)
    await new Promise(resolve => setTimeout(resolve, 25))
  }
}

const isPlaying = ({ terminal }: Run) => terminal.buffer.active.type === 'alternate' && HINT.test(screen(terminal).join('\n'))

/**
 * A shell that writes in color, runs `command` in the middle of a line, then
 * writes on: whatever the command left behind shows in what comes after it.
 */
const around = (command: string) =>
  `printf 'one\\ntwo \\033[1;31mred '; sh -c 'echo $$ >pid; ${command}'; echo $? >code; printf 'after'; stty -a >settings`
const PLAY = `exec "${process.execPath}" "${CLINT}" play ${NAME} heavy`
const pidOf = (home: string) => Number(readFileSync(join(home, 'pid'), 'utf8'))

test('however it ends, the terminal is as if it had never run', async () => {
  const still = folder('still')
  const control = start(still, '/bin/sh', ['-c', around('true')])
  await control.exit

  const ends: [string, number, (run: Run, home: string) => void][] = [
    ['a letter', 0, run => run.child.write('q')],
    ['an arrow', 0, run => run.child.write('\x1b[A')],
    ['Escape', 0, run => run.child.write('\x1b')],
    ['Ctrl-C', 0, run => run.child.write('\x03')],
    ['Ctrl-Z', 0, run => run.child.write('\x1a')],
    ['SIGINT', 130, (_, home) => process.kill(pidOf(home), 'SIGINT')],
    ['SIGTERM', 143, (_, home) => process.kill(pidOf(home), 'SIGTERM')],
    ['SIGHUP', 129, (_, home) => process.kill(pidOf(home), 'SIGHUP')],
    ['SIGQUIT', 131, (_, home) => process.kill(pidOf(home), 'SIGQUIT')],
  ]
  for (const [how, code, end] of ends) {
    const home = folder(how)
    const run = start(home, '/bin/sh', ['-c', around(PLAY)])
    await until(() => isPlaying(run), `${how}: it plays`)
    end(run, home)
    await run.exit

    assert.equal(Number(readFileSync(join(home, 'code'), 'utf8')), code, how)
    // Every cell with its colors, the scrollback, the cursor and which screen it is on.
    assert.deepEqual(picture(run.terminal), picture(control.terminal), how)
    assert.equal(readFileSync(join(home, 'settings'), 'utf8'), readFileSync(join(still, 'settings'), 'utf8'), how)
    assert.deepEqual(leftOn(run.raw()), [], how)
    assert.ok(!existsSync(join(home, '.config')), `${how}: it keeps nothing`)
  }
})

test('it plays the scene that is showing, moves, follows the window’s size, and changes nothing kept', async () => {
  const home = folder('kept')
  const state = join(home, '.config', 'clint', 'state.json')
  mkdirSync(join(home, '.config', 'clint'), { recursive: true })
  const last = NAMES.at(-1)
  writeFileSync(state, JSON.stringify({ scene: last, fall: 'heavy' }))
  const run = start(home, process.execPath, [CLINT, 'play'])
  const { terminal, child } = run

  await until(() => isPlaying(run), 'it plays')
  assert.match(screen(terminal).at(-1) ?? '', new RegExp(`^${last}, heavy: `))
  const first = screen(terminal).join('\n')
  await until(() => screen(terminal).join('\n') !== first, 'it moves')

  terminal.resize(90, 30)
  child.resize(90, 30)
  await until(() => screen(terminal)[28]?.startsWith('>') === true, 'the prompt is above the foot of the taller window')
  terminal.resize(40, 10)
  child.resize(40, 10)
  await until(() => screen(terminal)[8]?.startsWith('>') === true, 'and of the smaller one')
  assert.equal(screen(terminal).filter(row => row.startsWith('>')).length, 1)

  child.write(' ')
  assert.equal(await run.exit, 0)
  assert.equal(readFileSync(state, 'utf8'), JSON.stringify({ scene: last, fall: 'heavy' }))
})

test('a terminal that answers late does not end it, and a window that closes does', async () => {
  const home = folder('late')
  const run = start(home, process.execPath, [CLINT, 'play', NAME], false)
  await until(() => isPlaying(run), 'it plays without the answers')
  run.child.write('\x1b]11;rgb:1010/1010/2020\x1b\\\x1b[1;1R')
  await new Promise(resolve => setTimeout(resolve, 400))
  assert.equal(run.terminal.buffer.active.type, 'alternate')

  // The library has this, though its types leave it out.
  ;(run.child as unknown as { destroy(): void }).destroy()
  const late = new Promise<string>(resolve => setTimeout(() => resolve('still running'), 20_000).unref())
  assert.equal(await Promise.race([run.exit, late]), 129)
})

test('a scene that fails says so once the terminal is back', async () => {
  const home = folder('failing')
  const script = join(home, 'failing.ts')
  writeFileSync(
    script,
    `import { SCENES } from ${JSON.stringify(join(REPO, 'adapters/claude-code/hooks/scenes.ts'))}
     import { play } from ${JSON.stringify(join(REPO, 'cli/play.ts'))}
     SCENES[${JSON.stringify(NAME)}].backdrop.cells = () => { throw new Error('no such flake') }
     process.exitCode = await play([${JSON.stringify(NAME)}])`,
  )
  const run = start(home, process.execPath, [script])

  assert.equal(await run.exit, 1)
  assert.equal(run.terminal.buffer.active.type, 'normal')
  // After the other screen is gone, or it would go with it.
  assert.match(run.raw().split('\x1b[?1049l')[1] ?? '', new RegExp(`^clint: ${NAME} could not be drawn: Error: no such flake`))
  assert.deepEqual(leftOn(run.raw()), [])
})

test('with no terminal, no scene, or a word that names nothing, it says so in a line or two', () => {
  const home = folder('refused')
  const ran = (...words: string[]) => {
    const { status, stdout, stderr } = spawnSync(process.execPath, [CLINT, 'play', ...words], { env: envOf(home), encoding: 'utf8' })
    assert.equal(stdout, '')

    return { status, stderr }
  }

  assert.deepEqual(ran(NAME), { status: 1, stderr: 'clint: play needs a terminal to draw on.\n' })
  // `auto` is the scene that is due, so it gets as far as a named one does.
  assert.deepEqual(ran('auto'), { status: 1, stderr: 'clint: play needs a terminal to draw on.\n' })
  const usage = `Usage: clint play [${NAMES.join('|')}] [light|normal|heavy|storm]\n`
  assert.deepEqual(ran(), { status: 2, stderr: `clint: name a scene to play.\n${usage}` })
  assert.deepEqual(ran('tokyo'), { status: 2, stderr: usage })
})
