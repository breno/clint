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
import { BOXED, GLANCE_MS, LEAST, LIMIT_MS, NO_PICKER, keyed, linesOf } from './pick.ts'
import { HINT_MS, WORD_MS, frameOf } from './play.ts'
import type { Lines, Moment } from './play.ts'
import { picture, screen, terminalOf, type } from './rig.ts'

/** `clint play` and `clint pick`: their frames as they are composed, and the commands themselves on a pseudo-terminal. */

const REPO = fileURLToPath(new URL('..', import.meta.url))
const CLINT = join(REPO, 'cli', 'clint.ts')
const [NAME = 'xmas'] = NAMES
const HINT = /any key ends it/
const [UP, DOWN, RIGHT, LEFT] = ['\x1b[A', '\x1b[B', '\x1b[C', '\x1b[D']
/** What `clint pick` says when Enter kept a scene, after the scene and the fall. */
const ELSEWHERE = 'Claude Code and OpenCode take it once, where they have kept none yet. After that, /clint picks there.'

const scratch = mkdtempSync(join(tmpdir(), 'clint-play-'))
const running = new Set<{ kill(signal?: string): void }>()
after(() => {
  for (const child of running) {
    child.kill('SIGKILL')
  }
  rmSync(scratch, { recursive: true, force: true })
})

/** The time it takes a person to see the picker: a key that comes sooner is not for it. */
const seen = () => new Promise(resolve => setTimeout(resolve, GLANCE_MS + 200))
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

function start(
  home: string,
  command: string,
  args: string[],
  answers = true,
  more: Record<string, string> = {},
  [cols, rows] = [60, 16],
): Run {
  const terminal = terminalOf(cols, rows)
  const child = pty.spawn(command, args, { cols, rows, cwd: home, env: { ...envOf(home), ...more }, encoding: null })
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

test('on a terminal with no other screen, the last frame does not stay', async () => {
  const run = start(folder('only one'), '/bin/sh', ['-c', around(PLAY)])
  for (const final of ['h', 'l']) {
    run.terminal.parser.registerCsiHandler({ prefix: '?', final }, ([mode]) => mode === 1049)
  }
  await until(() => HINT.test(screen(run.terminal).join('\n')), 'it plays')
  assert.equal(run.terminal.buffer.active.type, 'normal')
  run.child.write('q')
  await run.exit

  assert.deepEqual(screen(run.terminal).filter(row => !blank(row)), ['after'])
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

const isPicking = ({ terminal }: Run) =>
  terminal.buffer.active.type === 'alternate' && /Enter keeps it/.test(screen(terminal).join('\n'))
const footOf = (lines: Lines): string => (lines.foot ?? []).map(({ text }) => text).join('')
/** What it wrote once the other screen was gone. */
const saidAfter = (run: Run): string => run.raw().split('\x1b[?1049l')[1] ?? ''
const keptIn = (home: string): unknown => JSON.parse(readFileSync(join(home, '.config', 'clint', 'state.json'), 'utf8'))

test('in the picker the arrows go through the scenes and the falls, Enter keeps, and any other key leaves', () => {
  const [first, second] = NAMES
  const at = { scene: NAME, fall: 'normal' } as const

  assert.deepEqual(keyed(RIGHT, at), { now: { scene: second, fall: 'normal' } })
  assert.deepEqual(keyed(LEFT, at), { now: { scene: NAMES.at(-1), fall: 'normal' } })
  // Round the end, and back to where it was.
  assert.deepEqual(keyed(RIGHT.repeat(NAMES.length), at), { now: { scene: first, fall: 'normal' } })
  assert.deepEqual(keyed(LEFT + RIGHT, at), { now: at })
  // Up is heavier and down lighter, and neither goes round.
  assert.equal(keyed(UP, at).now.fall, 'heavy')
  assert.equal(keyed(UP + UP + UP, at).now.fall, 'storm')
  assert.equal(keyed(DOWN, at).now.fall, 'light')
  assert.equal(keyed(DOWN + DOWN, at).now.fall, 'light')
  // A terminal may send its arrows the other way.
  assert.deepEqual(keyed('\x1bOC\x1bOA', at), keyed(RIGHT + UP, at))

  assert.deepEqual(keyed('\r', at), { now: at, end: 'keep' })
  assert.deepEqual(keyed(`${RIGHT}${UP}\r`, at), { now: { scene: second, fall: 'heavy' }, end: 'keep' })
  for (const key of ['q', ' ', '\x1b', '\x03', '\x1a', '\t', '\x1b[Z', '\x1b[5~', 'xmas']) {
    assert.deepEqual(keyed(key, at), { now: at, end: 'leave' }, JSON.stringify(key))
  }
  // What comes after the key that ends it moves nothing.
  assert.deepEqual(keyed(`q${RIGHT}\r`, at), { now: at, end: 'leave' })
})

test('the picker’s line says which scene shows and what the keys do, and stands for as long as it plays', () => {
  const now = { scene: NAME, fall: 'heavy' } as const
  const of = `1/${NAMES.length}`
  const full = `\u2190 \u2192 scene: ${NAME} ${of}   \u2191 \u2193 fall: heavy   Enter keeps it   other keys quit`

  assert.equal(footOf(linesOf(now, { columns: 80, rows: 16 })), full)
  assert.equal(linesOf(now, { columns: 80, rows: 16 }).head, undefined)
  // In a window too narrow for all of it, the keys without their names.
  assert.equal(footOf(linesOf(now, { columns: 60, rows: 16 })), `\u2190 \u2192 ${NAME} ${of}   \u2191 \u2193 heavy   Enter keeps it`)
  for (const scene of NAMES) {
    assert.match(footOf(linesOf({ scene, fall: 'normal' }, { columns: 80, rows: 16 })), /other keys quit$/, scene)
  }

  for (const ms of [0, HINT_MS * 10]) {
    const frame = frameOf(moment({ ...now, ms, lines: linesOf(now, { columns: 80, rows: 16 }) }))
    // The scene falls on past it, a blank after its last letter.
    assert.ok(plain(frame).at(-1)?.startsWith(`${full} `))
    assert.doesNotMatch(plain(frame).join('\n'), HINT)
    // The scene's name and the fall are bold.
    assert.match(frame.at(-1) ?? '', new RegExp(`\\x1b\\[0;1;[\\d;]+m${NAME} ${of}\\x1b\\[0;[^1]`))
  }
  // It is in one grey on a dark ground and in another on a light one, and a frame with it is still the window's size.
  const dark = frameOf(moment({ ...now, lines: linesOf(now, { columns: 80, rows: 16 }) })).at(-1)
  assert.notEqual(dark, frameOf(moment({ ...now, isDark: false, lines: linesOf(now, { columns: 80, rows: 16 }) })).at(-1))
  for (const [columns, rows] of [[200, 60], [20, 5], [3, 2], [1, 1]] as const) {
    const frame = plain(frameOf(moment({ columns, rows, lines: linesOf(now, { columns, rows }, { limitMs: LIMIT_MS }) })))
    assert.deepEqual([frame.length, ...new Set(frame.map(row => [...row].length))], [rows, columns])
  }
})

test('a picker that opened by itself says at the head why, and that it leaves by itself until a first key', () => {
  const now = { scene: NAME, fall: 'normal' } as const
  const why = 'clint: no scene is picked yet.'
  const limit = `With no key in ${LIMIT_MS / 1000} seconds, it skips by itself.`

  assert.equal(LIMIT_MS, 30_000)
  assert.deepEqual(linesOf(now, { columns: 80, rows: 16 }, { limitMs: LIMIT_MS }).head, [`${why} Pick one, or press any other key to skip.`, limit])
  assert.deepEqual(linesOf(now, { columns: 80, rows: 16 }, {}).head, [`${why} Pick one, or press any other key to skip.`])
  assert.deepEqual(linesOf(now, { columns: 60, rows: 16 }, { limitMs: LIMIT_MS }).head, [why, limit])
  assert.match(footOf(linesOf(now, { columns: 80, rows: 16 }, {})), /Enter keeps it   other keys skip$/)

  const frame = plain(frameOf(moment({ ms: HINT_MS * 10, lines: linesOf(now, { columns: 80, rows: 16 }, { limitMs: LIMIT_MS }) })))
  assert.ok(frame[0]?.startsWith(`${why} Pick one, or press any other key to skip. `))
  assert.ok(frame[1]?.startsWith(`${limit} `))
})

test('in a window with room for it, the picker says it all in a box of one size in the middle, with the scene around it', () => {
  const sizes = new Set<string>()
  for (const [columns, rows] of [[BOXED.columns, BOXED.rows], [120, 40]] as const) {
    for (const scene of NAMES) {
      for (const offer of [{ limitMs: LIMIT_MS }, {}, undefined]) {
        const now = { scene, fall: 'storm' } as const
        const lines = linesOf(now, { columns, rows }, offer)
        assert.deepEqual([lines.head, lines.foot], [undefined, undefined])
        const frame = plain(frameOf(moment({ ...now, columns, rows, lines })))
        assert.deepEqual([frame.length, ...new Set(frame.map(row => [...row].length))], [rows, columns])
        const top = frame.findIndex(row => row.includes('\u256d'))
        const foot = frame.findIndex(row => row.includes('\u2570'))
        const left = [...(frame[top] ?? '')].indexOf('\u256d')
        const right = [...(frame[top] ?? '')].indexOf('\u256e')
        sizes.add(`${offer ? 'offered' : 'asked'} ${columns} ${right - left} ${foot - top}`)
        assert.ok(top > 0 && left > 1 && right < columns - 2 && foot < rows - 4, `${scene} at ${columns} by ${rows}`)
        const inside = frame.slice(top, foot + 1).map(row => [...row].slice(left, right + 1).join('')).join('\n')
        assert.match(inside, new RegExp(`scene {3}${scene} +${NAMES.indexOf(scene) + 1} of ${NAMES.length} `))
        assert.match(inside, /fall {4}storm /)
        assert.match(inside, offer ? /Enter keeps it {4}any other key skips / : /Enter keeps it {4}any other key quits /)
        assert.equal(inside.includes('30 seconds'), offer?.limitMs !== undefined)
        // A blank edge around it, and the scene beyond.
        for (const row of frame.slice(top - 1, foot + 2)) {
          assert.match([...row].slice(left - 2, left).join('') + [...row].slice(right + 1, right + 3).join(''), /^ {4}$/)
        }
        assert.ok(frame.slice(0, foot).some(row => !blank([...row].slice(0, left - 2).join(''))), `${scene}: it falls beside the box`)
      }
    }
  }
  assert.equal(sizes.size, 4, 'one size for each, whatever shows')
})

test('the picker opens on the scene that is kept, shows each scene as the arrows move, and Enter keeps what shows', async () => {
  const home = folder('picked')
  mkdirSync(join(home, '.config', 'clint'), { recursive: true })
  const last = NAMES.at(-1)
  const count = NAMES.length
  // Kept beside the scene: whether its words show, and the minutes of `clint idle`.
  writeFileSync(join(home, '.config', 'clint', 'state.json'), JSON.stringify({ scene: last, fall: 'light', words: 'off', idle: 5 }))
  const run = start(home, process.execPath, [CLINT, 'pick'])
  const { terminal, child } = run
  const foot = () => screen(terminal).at(-1) ?? ''

  await until(() => isPicking(run), 'it opens')
  assert.ok(foot().startsWith(`\u2190 \u2192 ${last} ${count}/${count}   \u2191 \u2193 light   Enter keeps it `))
  // Right of the last is the first, and so on through them all.
  for (const [at, scene] of NAMES.entries()) {
    const { doing } = SCENES[scene]
    const wordAt = 16 - 2 - stripRowsOf(scene) - 1
    child.write(RIGHT)
    await until(() => foot().startsWith(`\u2190 \u2192 ${scene} ${at + 1}/${count} `), `${scene} is named`)
    await until(() => screen(terminal).slice(0, wordAt).some(row => !blank(row)), `${scene}: its backdrop`)
    if (doing.length > 0) {
      await until(() => screen(terminal)[wordAt]?.startsWith(`* ${doing[0]}\u2026`) === true, `${scene}: its first word`)
    }
  }
  child.write(LEFT)
  await until(() => foot().includes(` ${NAMES.at(-2)} ${count - 1}/${count} `), 'left is the scene before')
  child.write(UP + UP + UP)
  await until(() => foot().includes('\u2191 \u2193 storm'), 'up is thicker, to the end')
  terminal.resize(90, 30)
  child.resize(90, 30)
  await until(() => screen(terminal).some(row => /\u2502 {3}\u2191 \u2193  fall    storm +\u2502/.test(row)), 'the box, in a larger window')
  assert.ok(!screen(terminal).at(-1)?.includes('Enter'), 'and nothing at the foot')

  child.write('\r')
  assert.equal(await run.exit, 0)
  assert.equal(saidAfter(run), `Scene: ${NAMES.at(-2)}. Fall: storm. ${ELSEWHERE}\r\n`)
  assert.deepEqual(keptIn(home), { scene: NAMES.at(-2), fall: 'storm', words: 'off', idle: 5 })
  assert.deepEqual(leftOn(run.raw()), [])
})

test('however the picker ends, the terminal is as if it had only said its line, and only Enter keeps anything', async () => {
  const kept = `Scene: ${NAME}. Fall: normal. ${ELSEWHERE}`
  const PICK = `exec "${process.execPath}" "${CLINT}" pick`
  const ends: [string, number, string, (run: Run, home: string) => void][] = [
    ['a letter', 0, 'Nothing changed.', run => run.child.write('q')],
    ['Escape', 0, 'Nothing changed.', run => run.child.write('\x1b')],
    ['Ctrl-C', 0, 'Nothing changed.', run => run.child.write('\x03')],
    ['Enter', 0, kept, run => run.child.write('\r')],
    ['SIGTERM', 143, '', (_, home) => process.kill(pidOf(home), 'SIGTERM')],
    ['SIGHUP', 129, '', (_, home) => process.kill(pidOf(home), 'SIGHUP')],
  ]
  for (const [how, code, said, end] of ends) {
    const still = folder(`picking, still: ${how}`)
    const control = start(still, '/bin/sh', ['-c', around(said === '' ? 'true' : `echo "${said}"`)])
    await control.exit
    const home = folder(`picking: ${how}`)
    const run = start(home, '/bin/sh', ['-c', around(PICK)])
    await until(() => isPicking(run), `${how}: it opens`)
    end(run, home)
    await run.exit

    assert.equal(Number(readFileSync(join(home, 'code'), 'utf8')), code, how)
    assert.deepEqual(picture(run.terminal), picture(control.terminal), how)
    assert.equal(readFileSync(join(home, 'settings'), 'utf8'), readFileSync(join(still, 'settings'), 'utf8'), how)
    assert.deepEqual(leftOn(run.raw()), [], how)
    if (how === 'Enter') {
      assert.deepEqual(keptIn(home), { scene: NAME, fall: 'normal' })
    } else {
      assert.ok(!existsSync(join(home, '.config')), `${how}: it keeps nothing`)
    }
  }
})

test('a pick that cannot be kept says so once the terminal is back', async () => {
  const home = folder('unkept')
  // A file where the folder for what is kept would go.
  writeFileSync(join(home, '.config'), '')
  const run = start(home, process.execPath, [CLINT, 'pick'])
  await until(() => isPicking(run), 'it opens')
  run.child.write('\r')

  assert.equal(await run.exit, 1)
  assert.equal(run.terminal.buffer.active.type, 'normal')
  assert.match(saidAfter(run), /^clint: the scene could not be kept in .*state\.json: /)
  assert.deepEqual(leftOn(run.raw()), [])
})

test('with no terminal the picker says so, with a word it does not take how it is used, and it keeps nothing', () => {
  const home = folder('unpicked')
  const ran = (...words: string[]) => {
    const { status, stdout, stderr } = spawnSync(process.execPath, [CLINT, 'pick', ...words], { env: envOf(home), encoding: 'utf8' })

    return { status, stdout, stderr }
  }

  assert.deepEqual(ran(), { status: 1, stdout: '', stderr: 'clint: pick needs a terminal to draw on.\n' })
  assert.deepEqual(ran(NAME), { status: 2, stdout: '', stderr: 'Usage: clint pick\n' })
  assert.deepEqual(ran('once', 'more'), { status: 2, stdout: '', stderr: 'Usage: clint pick\n' })
  // The picker that opens by itself does not open at all, and says nothing.
  assert.deepEqual(ran('once'), { status: 0, stdout: '', stderr: '' })
  assert.ok(!existsSync(join(home, '.config')))
})

test('pick once stays shut, says nothing and keeps nothing where something is kept, CI or CLINT_NO_PICKER is set, or the window is too small', async () => {
  const ONCE = [CLINT, 'pick', 'once']
  // With anything kept, a scene or none, it has been picked or declined.
  const declined = folder('once, declined')
  mkdirSync(join(declined, '.config', 'clint'), { recursive: true })
  writeFileSync(join(declined, '.config', 'clint', 'state.json'), JSON.stringify({ scene: 'off', fall: 'normal' }))
  const shut: [string, Record<string, string>, [number, number]?][] = [
    [declined, {}],
    // Any value says it, as the tools that read CI take it.
    [folder('once, in CI'), { CI: 'true' }],
    [folder('once, in CI by any word'), { CI: 'no' }],
    [folder('once, told not to'), { [NO_PICKER]: '1' }],
    [folder('once, told not to by any word'), { [NO_PICKER]: '0' }],
    // One column, or one row, under the smallest window.
    [folder('once, too narrow'), {}, [LEAST.columns - 1, 30]],
    [folder('once, too short'), {}, [120, LEAST.rows - 1]],
  ]
  for (const [home, more, size] of shut) {
    const run = start(home, process.execPath, ONCE, true, more, size)
    assert.equal(await run.exit, 0, home)
    assert.equal(run.raw(), '', home)
    assert.equal(existsSync(join(home, '.config')), home === declined, home)
  }

  // The smallest window it opens in holds its lines whole, in their shorter form, and rows of the scene alone.
  assert.deepEqual(LEAST, { columns: 48, rows: 12 })
  const small = start(folder('once, smallest'), process.execPath, ONCE, true, {}, [LEAST.columns, LEAST.rows])
  await until(() => isPicking(small), 'it opens in the smallest window')
  const [head, limited, ...rest] = screen(small.terminal)
  assert.ok(head?.startsWith('clint: no scene is picked yet. '))
  assert.equal(limited?.trimEnd(), `With no key in ${LIMIT_MS / 1000} seconds, it skips by itself.`)
  assert.equal(rest.at(-1)?.trimEnd(), `\u2190 \u2192 ${NAME} 1/${NAMES.length}   \u2191 \u2193 normal   Enter keeps it`)
  // Every scene's name fits there, with the longest word for a fall.
  for (const scene of NAMES) {
    const foot = footOf(linesOf({ scene, fall: 'normal' }, LEAST, {}))
    assert.ok(foot.endsWith('Enter keeps it') && foot.length < LEAST.columns, scene)
  }
  small.child.write('q')
  assert.equal(await small.exit, 0)

  // Asked for by its own name, the picker opens whatever the variable says.
  const asked = start(folder('asked for'), process.execPath, [CLINT, 'pick'], true, { [NO_PICKER]: '1', CI: 'true' })
  await until(() => isPicking(asked), 'clint pick opens')
  asked.child.write('q')
  assert.equal(await asked.exit, 0)
  assert.equal(saidAfter(asked), 'Nothing changed.\r\n')
})

test('pick once opens where nothing is kept, and keeps a scene only on Enter', async () => {
  const ONCE = [CLINT, 'pick', 'once']
  const why = 'clint: no scene is picked yet.'
  const limit = `With no key in ${LIMIT_MS / 1000} seconds, it skips by itself.`

  const taken = folder('once, taken')
  const run = start(taken, process.execPath, ONCE)
  await until(() => isPicking(run), 'it opens')
  await seen()
  assert.ok(screen(run.terminal)[0]?.startsWith(`${why} `))
  assert.ok(screen(run.terminal)[1]?.startsWith(`${limit} `))
  assert.match(screen(run.terminal).at(-1) ?? '', new RegExp(`${NAME} 1/${NAMES.length} `))
  // A first key shows that somebody is there: it no longer leaves by itself.
  run.child.write(RIGHT)
  await until(() => !screen(run.terminal).join('\n').includes(limit), 'the limit is gone')
  assert.ok(screen(run.terminal)[0]?.startsWith(`${why} `))
  run.child.write('\r')
  assert.equal(await run.exit, 0)
  assert.equal(saidAfter(run), `Scene: ${NAMES[1]}. Fall: normal.\r\n`)
  assert.deepEqual(keptIn(taken), { scene: NAMES[1], fall: 'normal' })

  const skipped = folder('once, skipped')
  const other = start(skipped, process.execPath, ONCE)
  await until(() => isPicking(other), 'it opens')
  await seen()
  other.child.write('q')
  assert.equal(await other.exit, 0)
  assert.equal(saidAfter(other), '')
  assert.ok(!existsSync(join(skipped, '.config')), 'a key that skips keeps nothing')
  assert.deepEqual(leftOn(other.raw()), [])
})

test('keys typed before the picker could open by itself keep it shut, and with no key at all it leaves by itself', async () => {
  // Typed while what ran before it was still at work: they were not meant for it.
  const early = folder('once, typed ahead')
  const ahead = start(early, process.execPath, [CLINT, 'pick', 'once'])
  ahead.child.write('\r')
  assert.equal(await ahead.exit, 0)
  assert.doesNotMatch(ahead.raw(), /\x1b\[\?1049h/)
  assert.ok(!existsSync(join(early, '.config')))

  // The limit, with a shorter one than a person is given.
  const home = folder('once, nobody')
  const script = join(home, 'offer.ts')
  writeFileSync(
    script,
    `import { offer } from ${JSON.stringify(join(REPO, 'cli/pick.ts'))}
     const { code, isOpened, end, ahead } = await offer(1500)
     process.stdout.write(JSON.stringify({ code, isOpened, end, ahead: String(ahead) }))`,
  )
  const alone = start(home, process.execPath, [script])
  await until(() => isPicking(alone), 'it opens')
  assert.match(screen(alone.terminal)[1] ?? '', /^With no key in 2 seconds, it skips by itself\./)
  assert.equal(await alone.exit, 0)
  // As a key that is not Enter ends it.
  assert.equal(saidAfter(alone), '{"code":0,"isOpened":true,"end":"leave","ahead":""}')
  assert.deepEqual(leftOn(alone.raw()), [])

  const stays = start(folder('once, somebody'), process.execPath, [script])
  await until(() => isPicking(stays), 'it opens')
  await seen()
  stays.child.write(RIGHT)
  await new Promise(resolve => setTimeout(resolve, 2000))
  assert.equal(stays.terminal.buffer.active.type, 'alternate')
  stays.child.write('\r')
  assert.equal(await stays.exit, 0)
  assert.equal(saidAfter(stays), '{"code":0,"isOpened":true,"end":"keep","ahead":""}')

  // On its way before the picker could be seen: that was for something else, Enter as much as any other.
  for (const key of ['\r', 'f']) {
    const late = start(folder(`once, on its way ${key === 'f'}`), process.execPath, [script])
    await until(() => late.raw().includes('\x1b[?1049h'), 'it opens')
    late.child.write(key)
    assert.equal(await late.exit, 0)
    assert.equal(saidAfter(late), JSON.stringify({ code: 0, isOpened: false, ahead: key }))
    assert.deepEqual(leftOn(late.raw()), [])
  }
})
