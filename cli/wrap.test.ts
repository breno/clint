import assert from 'node:assert/strict'
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { fileURLToPath } from 'node:url'

import pty from '@lydell/node-pty'
import type { Terminal } from '@xterm/headless'

import type { Kept } from '../adapters/claude-code/hooks/lib/showing.ts'
import { NAMES } from '../adapters/claude-code/hooks/scenes.ts'
import { GLANCE_MS } from './pick.ts'
import { apart, picture, screen, startingAt, terminalOf, type } from './rig.ts'
import { writeState } from './state.ts'
import { QUIET_MS } from './wake.ts'

/**
 * The wrapper run for real, on a pseudo-terminal with an emulated terminal at
 * the far end that answers what a terminal answers.
 */

const REPO = fileURLToPath(new URL('..', import.meta.url))
const CLINT = join(REPO, 'cli', 'clint.ts')
const PROBE = '\x1b]11;?\x1b\\\x1b[6n'
/** The programs run here write plain ASCII, so whatever else is on the screen is the scene's. */
const DROPS = /[^\x00-\x7f]/

const scratch = mkdtempSync(join(tmpdir(), 'clint-wrap-'))
// The scene these runs read is kept here, not where the real one is.
process.env.XDG_CONFIG_HOME = scratch
const running = new Set<{ kill(signal?: string): void }>()
after(() => {
  for (const child of running) {
    child.kill('SIGKILL')
  }
  rmSync(scratch, { recursive: true, force: true })
})

type Run = {
  terminal: Terminal
  /** Everything the terminal was sent, a character a byte. */
  raw: () => string
  write: (typed: string | Buffer) => void
  resize: (columns: number, rows: number) => void
  /** Takes the terminal away, as a window that closes does. */
  close: () => void
  pid: number
  exit: Promise<number>
}

/** Starts a command on a terminal of its own, which may be one that leaves what it is asked to the test. */
function start(command: string, args: string[], columns = 60, rows = 16, answers = true, more: Record<string, string> = {}): Run {
  const terminal = terminalOf(columns, rows)
  const child = pty.spawn(command, args, {
    name: 'xterm-256color',
    cols: columns,
    rows,
    cwd: scratch,
    env: { ...process.env, COLORTERM: 'truecolor', CLINT_WRAPPED: '', CLINT_THEME: '', ...more },
    encoding: null,
  })
  running.add(child)
  let raw = ''
  // The emulator answers where the cursor is; the color of its background it is asked here.
  terminal.onData(answer => answers && child.write(answer))
  terminal.parser.registerOscHandler(11, text => {
    if (text === '?' && answers) {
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

  return {
    terminal,
    raw: () => raw,
    write: typed => child.write(typed as string),
    resize: (c, r) => {
      terminal.resize(c, r)
      child.resize(c, r)
    },
    // The library has this, though its types leave it out.
    close: () => (child as unknown as { destroy(): void }).destroy(),
    pid: child.pid,
    exit,
  }
}

function wrapped(args: string[], columns?: number, rows?: number, answers?: boolean, more?: Record<string, string>): Run {
  return start(process.execPath, [CLINT, 'wrap', ...args], columns, rows, answers, more)
}

/** Waits until something holds, or says what never did. */
async function until(holds: () => boolean, what: string, ms = 5000): Promise<void> {
  const end = Date.now() + ms
  while (!holds()) {
    assert.ok(Date.now() < end, `never happened: ${what}`)
    await new Promise(resolve => setTimeout(resolve, 25))
  }
}

function show(showing: Kept): void {
  writeState(showing)
}

/** Every row the terminal holds, scrollback first. */
function everything(terminal: Terminal): string {
  const buffer = terminal.buffer.active

  return Array.from({ length: buffer.length }, (_, y) => buffer.getLine(y)?.translateToString(true) ?? '').join('\n')
}

/** The places of the drops on the screen, and whether each keeps clear of everything written. */
function dropsOn(terminal: Terminal): { count: number; touching: number } {
  const rows = screen(terminal)
  let count = 0
  let touching = 0
  rows.forEach(row => {
    const cells = [...row.padEnd(terminal.cols)]
    cells.forEach((cell, x) => {
      if (!DROPS.test(cell)) {
        return
      }
      count++
      const beside = [cells[x - 1], cells[x + 1]].filter(other => other !== undefined && other !== ' ')
      touching += beside.filter(other => !DROPS.test(other ?? '')).length
    })
  })

  return { count, touching }
}

test('with the scene off, the terminal gets what the program wrote and nothing else', async () => {
  show({ scene: 'off', fall: 'light' })
  const script = 'printf "one\\ntwo \\033[31mred\\033[0m\\n"; printf "\\033[5;5Hthere\\n"; exit 5'
  const alone = start('/bin/sh', ['-c', script])
  const under = wrapped(['/bin/sh', '-c', script])

  assert.equal(await alone.exit, 5)
  assert.equal(await under.exit, 5)
  // Before the program starts the terminal is asked two things; it shows neither.
  assert.equal(under.raw(), `${PROBE}${alone.raw()}`)
  assert.deepEqual(screen(under.terminal), screen(alone.terminal))
})

test('with a scene on, it falls around the program, and none of it is left behind', async () => {
  show({ scene: 'chatsubo', fall: 'heavy' })
  const lines = 'i=0; while [ $i -lt 40 ]; do echo "line $i"; i=$((i+1)); done'
  const script = `printf "\\033[2J\\033[Hhello there\\n"; read line; ${lines}; exit 3`
  const under = wrapped(['/bin/sh', '-c', script])

  await until(() => dropsOn(under.terminal).count > 3, 'the scene shows')
  const first = screen(under.terminal).join('\n')
  assert.equal(dropsOn(under.terminal).touching, 0)
  assert.match(first, /^hello there( |$)/m)

  await until(() => screen(under.terminal).join('\n') !== first, 'the scene moves')
  assert.equal(dropsOn(under.terminal).touching, 0)

  under.write('\r')
  assert.equal(await under.exit, 3)
  const all = everything(under.terminal)
  assert.doesNotMatch(all, DROPS)
  for (let line = 0; line < 40; line++) {
    assert.match(all, new RegExp(`^line ${line}$`, 'm'))
  }
  assert.match(all, /^hello there$/m)
})

test('auto changes to the scene that is due when its hour comes, with the program still running', async () => {
  show({ scene: 'auto', fall: 'heavy' })
  // A few seconds before the evening: it snows until then, and then it rains.
  process.env.NODE_OPTIONS = startingAt(new Date(2028, 2, 3, 19, 59, 57))
  const under = wrapped(['/bin/sh', '-c', 'printf "hello there\\n"; read line'])
  delete process.env.NODE_OPTIONS
  const isThere = (glyphs: RegExp) => () => glyphs.test(screen(under.terminal).join('\n'))

  await until(isThere(/[\u2745\u2746\u273b]/), 'it snows')
  assert.equal(isThere(/[\u2575\u2577\u2502]/)(), false)
  await until(isThere(/[\u2575\u2577\u2502]/), 'it rains', 10_000)
  assert.equal(isThere(/[\u2745\u2746\u273b]/)(), false)
  under.write('\r')
  assert.equal(await under.exit, 0)
})

test('what is typed reaches the program byte for byte: keys, the mouse, a paste, half a character', async () => {
  show({ scene: 'chatsubo', fall: 'heavy' })
  const typed = Buffer.concat([
    Buffer.from('a\x03\x1a\x1b[A\x1b[<0;10;5M\x1b[<0;10;5m\x1b[200~pasted \u2744\r\n\x1b[201~\x1b[97;5u\x1b[I\x1b[O'),
    Buffer.from([0x1b, 0x5b, 0x4d, 0x20, 0xff, 0xfe, 0xe2, 0x9d, 0x00]),
  ])
  const echo = `process.stdin.setRawMode(true); let all = Buffer.alloc(0)
    process.stdout.write('\\x1b[2J\\x1b[Hready')
    process.stdin.on('data', bytes => {
      all = Buffer.concat([all, bytes])
      if (all.length >= ${typed.length}) {
        process.stdout.write('\\r\\ngot ' + all.toString('hex') + '\\r\\n')
        process.exit(0)
      }
    })`
  const under = wrapped([process.execPath, '-e', echo], 200, 16)

  await until(() => /ready/.test(screen(under.terminal).join('\n')), 'the program starts')
  under.write(typed)
  assert.equal(await under.exit, 0)
  assert.match(everything(under.terminal), new RegExp(`^got ${typed.toString('hex')}$`, 'm'))
})

test('the program’s terminal is the person’s own, and no other user can read what is typed there', async () => {
  show({ scene: 'off', fall: 'light' })
  const look = `const { uid, mode } = fs.fstatSync(0); console.log('uid', uid, 'open to others', mode & 0o046)`
  const under = wrapped([process.execPath, '-e', look])

  assert.equal(await under.exit, 0)
  // Others may at most write a message to it, as they may to any terminal.
  assert.match(everything(under.terminal), new RegExp(`^uid ${process.getuid?.()} open to others 0$`, 'm'))
})

test('the terminal’s late answers are not typed into the program, and the answers to its own questions are', async () => {
  show({ scene: 'off', fall: 'normal' })
  const answers = '\x1b]11;rgb:1010/1010/2020\x1b\\\x1b[1;1R'
  // It says all that reaches it, and at a `?` asks what the wrapper asked.
  const program = `process.stdin.setRawMode(true)
    process.stdout.write('ready')
    process.stdin.on('data', bytes => {
      process.stdout.write('<' + bytes.toString('hex') + '>')
      if (bytes.includes('?')) process.stdout.write(${JSON.stringify(PROBE)})
      if (bytes.includes('q')) process.exit(0)
    })`
  const under = wrapped([process.execPath, '-e', program], 200, 16, false)
  const heard = () => [...under.raw().matchAll(/<(\w+)>/g)].map(([, hex]) => hex).join('')
  const hex = (text: string) => Buffer.from(text).toString('hex')

  await until(() => under.raw().includes('ready'), 'the program starts without the answers')
  under.write(`${answers}?`)
  await until(() => heard() !== '', 'the program hears the key')
  assert.equal(heard(), hex('?'))

  await until(() => under.raw().split(PROBE).length === 3, 'the program asks for itself')
  under.write(answers)
  await until(() => heard() !== hex('?'), 'the program hears its answers')
  under.write('q')
  assert.equal(await under.exit, 0)
  assert.equal(heard(), hex(`?${answers}q`))
})

test('a terminal that says where its cursor is first, and its color later, types nothing into the program', async () => {
  // As GNU screen does.
  show({ scene: 'off', fall: 'normal' })
  const color = '\x1b]11;rgb:1010/1010/2020\x1b\\'
  const program = `process.stdin.setRawMode(true)
    process.stdout.write('ready')
    process.stdin.on('data', bytes => {
      process.stdout.write('<' + bytes.toString('hex') + '>')
      if (bytes.includes('?')) process.stdout.write('\\x1b]11;?\\x1b\\\\')
      if (bytes.includes('q')) process.exit(0)
    })`
  const under = wrapped([process.execPath, '-e', program], 200, 16, false)
  const heard = () => [...under.raw().matchAll(/<(\w+)>/g)].map(([, hex]) => hex).join('')
  const hex = (text: string) => Buffer.from(text).toString('hex')

  await until(() => under.raw().includes(PROBE), 'the wrapper asks')
  under.write('\x1b[1;1R')
  await until(() => under.raw().includes('ready'), 'the program starts')
  under.write(`${color}?`)
  await until(() => heard() !== '', 'the program hears the key')
  assert.equal(heard(), hex('?'))

  await until(() => under.raw().split('\x1b]11;?').length === 3, 'the program asks for itself')
  under.write(color)
  await until(() => heard() !== hex('?'), 'the program hears its answer')
  under.write('q')
  assert.equal(await under.exit, 0)
  assert.equal(heard(), hex(`?${color}q`))
})

test('a scene picked while the program runs shows within a second or so, and goes as fast', async () => {
  show({ scene: 'off', fall: 'heavy' })
  const under = wrapped(['/bin/sh', '-c', 'printf "\\033[2J\\033[Hwaiting\\n"; read line'])

  await until(() => /waiting/.test(screen(under.terminal).join('\n')), 'the program starts')
  await new Promise(resolve => setTimeout(resolve, 300))
  assert.equal(dropsOn(under.terminal).count, 0)

  show({ scene: 'chatsubo', fall: 'heavy' })
  await until(() => dropsOn(under.terminal).count > 3, 'the scene shows', 2500)

  show({ scene: 'off', fall: 'heavy' })
  await until(() => dropsOn(under.terminal).count === 0, 'the scene goes', 2500)

  under.write('\r')
  assert.equal(await under.exit, 0)
})

test('the terminal is given back as a shell expects it', async () => {
  show({ scene: 'chatsubo', fall: 'heavy' })
  // A shell on the terminal runs the wrapper, then says how the terminal is set.
  const clint = `${JSON.stringify(process.execPath)} ${JSON.stringify(CLINT)}`
  const program = `/bin/sh -c 'printf "\\033[2J\\033[Hup\\n"; sleep 1'`
  const shell = start('/bin/sh', ['-c', `${clint} wrap ${program}; stty -a`])

  assert.equal(await shell.exit, 0)
  const settings = everything(shell.terminal)
  for (const setting of ['icanon', 'echo', 'opost', 'isig', 'icrnl']) {
    assert.match(settings, new RegExp(`(^|\\s)${setting}(\\s|;|$)`, 'm'), `${setting} is back on`)
  }
  assert.doesNotMatch(settings, DROPS)
})

test('the program’s terminal follows the window’s size', async () => {
  show({ scene: 'chatsubo', fall: 'heavy' })
  const sized = `process.stdout.write('\\x1b[2J\\x1b[Hready ' + process.stdout.columns + 'x' + process.stdout.rows)
    process.stdout.on('resize', () => {
      process.stdout.write('\\x1b[2J\\x1b[Hnow ' + process.stdout.columns + 'x' + process.stdout.rows + '\\r\\n')
      if (process.stdout.columns === 70) setTimeout(() => process.exit(0), 600)
    })
    setInterval(() => {}, 1000)`
  const under = wrapped([process.execPath, '-e', sized])

  await until(() => /ready 60x16/.test(screen(under.terminal).join('\n')), 'the program starts at the window’s size')
  await until(() => dropsOn(under.terminal).count > 3, 'the scene shows')
  under.resize(70, 20)

  // The program redraws at the new size, and the scene comes back around it.
  await until(() => /now 70x20/.test(screen(under.terminal).join('\n')), 'the program hears of the new size')
  assert.equal(await under.exit, 0)
  // The rows a terminal may have brought back as it grew went up into the scrollback, as they were.
  assert.deepEqual(screen(under.terminal).filter(row => row !== ''), ['now 70x20'])
})

test('around a program that does not redraw, the scene goes on after a resize, and keys like an answer go through', async () => {
  show({ scene: 'chatsubo', fall: 'heavy' })
  const program = `process.stdin.setRawMode(true)
    process.stdout.write('\\x1b[2J\\x1b[Hone\\r\\ntwo\\r\\n> ')
    process.stdin.on('data', bytes => {
      if (bytes.includes('q')) process.exit(0)
      process.stdout.write('<' + bytes.toString('hex') + '>')
    })`
  const under = wrapped([process.execPath, '-e', program], 60, 16, false)
  await until(() => under.raw().includes(PROBE), 'the wrapper asks')
  // It says where the cursor is, and never its color.
  under.write('\x1b[1;1R')
  await until(() => dropsOn(under.terminal).count > 3, 'the scene shows')
  const written = under.raw().length
  under.resize(50, 12)
  await until(() => under.raw().slice(written).includes('two'), 'the screen is written again, with no output to wake it')
  await until(() => dropsOn(under.terminal).count > 3, 'the scene is back')
  assert.deepEqual(screen(under.terminal).slice(0, 3).map(row => row.replace(/[^\w>].*/, '')), ['one', 'two', '>'])

  // With the scene off no frame is due, and the screen is still written again: the terminal may bring back what it moved.
  show({ scene: 'off', fall: 'heavy' })
  await until(() => dropsOn(under.terminal).count === 0, 'the scene is gone')
  const off = under.raw().length
  under.resize(60, 16)
  await until(() => under.raw().slice(off).includes('two'), 'the screen is written again with the scene off')

  // Alt with a bracket, and a digit, in one piece.
  under.write('\x1b]1')
  await until(() => under.raw().includes('<1b5d31>'), 'the program hears the keys')
  under.write('q')
  assert.equal(await under.exit, 0)
})

test('Ctrl-C is the program’s: it ends it, and the wrapper exits as the program did', async () => {
  show({ scene: 'chatsubo', fall: 'heavy' })
  const under = wrapped(['/bin/sh', '-c', 'printf "\\033[2J\\033[Hbusy\\n"; exec sleep 30'])

  await until(() => dropsOn(under.terminal).count > 3, 'the scene shows')
  under.write('\x03')

  assert.equal(await under.exit, 130)
  assert.doesNotMatch(everything(under.terminal), DROPS)
})

test('told to stop, it stops the program, and turns off what the program left on', async () => {
  show({ scene: 'chatsubo', fall: 'heavy' })
  for (const [signal, status] of [['SIGTERM', 143], ['SIGQUIT', 131]] as const) {
    const under = wrapped([
      '/bin/sh',
      '-c',
      'printf "\\033[?1049h\\033[?25l\\033[?1000h\\033[?1006h\\033[?2004h\\033[2J\\033[Hfull screen"; exec sleep 30',
    ])

    await until(() => dropsOn(under.terminal).count > 3, 'the scene shows')
    assert.equal(under.terminal.buffer.active.type, 'alternate')
    process.kill(under.pid, signal)

    assert.equal(await under.exit, status, signal)
    const { terminal } = under
    assert.equal(terminal.buffer.active.type, 'normal', signal)
    assert.equal(terminal.modes.mouseTrackingMode, 'none', signal)
    assert.equal(terminal.modes.bracketedPasteMode, false, signal)
    assert.match(picture(terminal).at(-1) ?? '', /showing$/, signal)
    assert.doesNotMatch(everything(terminal), DROPS, signal)
  }
})

test('a window that closes takes the wrapper with it', async () => {
  show({ scene: 'chatsubo', fall: 'heavy' })
  const under = wrapped(['/bin/sh', '-c', 'printf "\\033[2J\\033[Hbusy\\n"; exec sleep 30'])

  await until(() => dropsOn(under.terminal).count > 3, 'the scene shows')
  under.close()
  const late = new Promise<string>(resolve => setTimeout(() => resolve('still running'), 5000).unref())

  // 129 is how a program ends that was hung up on.
  assert.equal(await Promise.race([under.exit, late]), 129)
})

test('the signal that opens Node’s debugger opens nothing here', async () => {
  show({ scene: 'off', fall: 'normal' })
  const under = wrapped(['/bin/sh', '-c', 'printf "\\033[2J\\033[Hbusy\\n"; exec sleep 30'])

  await until(() => screen(under.terminal).some(row => row.includes('busy')), 'the program shows')
  process.kill(under.pid, 'SIGUSR1')
  await new Promise(resolve => setTimeout(resolve, 600))

  assert.doesNotMatch(under.raw(), /Debugger listening/)
  under.write('\x03')
  assert.equal(await under.exit, 130)
})

test('nor does it while the wrapper still waits for the terminal to answer', async () => {
  show({ scene: 'off', fall: 'normal' })
  const under = wrapped(['/bin/sh', '-c', 'echo busy; exec sleep 30'], 60, 16, false)

  await until(() => under.raw().includes(PROBE), 'the terminal is asked')
  process.kill(under.pid, 'SIGUSR1')
  await until(() => under.raw().includes('busy'), 'the program starts all the same')

  assert.doesNotMatch(under.raw(), /Debugger listening/)
  under.write('\x03')
  assert.equal(await under.exit, 130)
})

test('on a terminal, a clone with nothing installed says what to install, and runs the program all the same', async () => {
  const clone = join(scratch, 'clone')
  const isSource = (path: string) => !path.includes('node_modules')
  cpSync(join(REPO, 'cli'), join(clone, 'cli'), { recursive: true, filter: isSource })
  cpSync(join(REPO, 'adapters', 'claude-code', 'hooks'), join(clone, 'adapters', 'claude-code', 'hooks'), { recursive: true, filter: isSource })
  cpSync(join(REPO, 'adapters', 'opencode', 'paint.ts'), join(clone, 'adapters', 'opencode', 'paint.ts'))
  const bare = start(process.execPath, [join(clone, 'cli', 'clint.ts'), 'wrap', 'sh', '-c', 'echo it ran; exit 7'])

  assert.equal(await bare.exit, 7)
  const shown = everything(bare.terminal).replace(/\n/g, '')
  assert.match(shown, /cd .*cli && npm ci --ignore-scripts/)
  assert.match(shown, /it ran/)
})

/** `clint idle` takes whole minutes; kept by hand, a second and a half does. */
const SOON = 0.025
/** The strip of chatsubo, which is only ever on the whole screen. */
const isTaken = (run: Run) => (): boolean => screen(run.terminal).join('\n').includes('B A R')

/** A program that draws a screen, says in hex what reaches it, and ends at a `q`. */
function teller(start: string): string[] {
  const program = `process.stdin.setRawMode(true)
    process.stdout.write(${JSON.stringify(start)} + 'ready \\x1b[1;35;44m ')
    process.stdin.on('data', bytes => {
      process.stdout.write('<' + bytes.toString('hex') + '>')
      if (bytes.includes('q')) process.exit(0)
    })`

  return [process.execPath, '-e', program]
}

/** Waits until the keyboard has been still for long enough that a key is the program's again. */
const still = () => new Promise(resolve => setTimeout(resolve, QUIET_MS + 100))

test('after the idle time the scene has the whole screen, and a key brings the program back and stays back', async () => {
  for (const [what, start_] of Object.entries({ 'on the main screen': 'one\r\n\x1b[31mtwo\r\n', 'on the other screen': '\x1b[?1049h\x1b[H\x1b[2J\x1b[3;2H' })) {
    writeState({ scene: 'chatsubo', fall: 'heavy' }, SOON)
    const program = teller(start_)
    const alone = start(program[0] as string, program.slice(1))
    const under = wrapped(program)
    await until(() => alone.raw().includes('ready') && under.raw().includes('ready'), 'both start')
    await until(isTaken(under), `the screen is taken ${what}`)
    assert.doesNotMatch(screen(under.terminal).join('\n'), /ready|two/)

    under.write('\x1b[I')
    await until(() => under.raw().includes('<1b5b49>'), 'a report of the focus goes through')
    alone.write('\x1b[I')
    await until(isTaken(under), 'and it is taken again after that')
    show({ scene: 'chatsubo', fall: 'heavy' })
    under.write('a\x1b[200~pasted')
    await until(() => !isTaken(under)(), 'a key gives it back', 1000)
    under.write('still\x1b[201~')
    await new Promise(resolve => setTimeout(resolve, 100))
    writeState({ scene: 'off', fall: 'heavy' }, SOON)
    await until(() => dropsOn(under.terminal).count === 0, 'the scene goes', 2500)
    assert.deepEqual(apart(under.terminal, alone.terminal), [], what)

    await still()
    under.write('b')
    alone.write('b')
    await until(() => under.raw().includes('<62>') && alone.raw().includes('<62>'), 'the next key goes through')
    // What it heard is on its screen: the report and that key, and nothing of what woke it.
    assert.match(screen(under.terminal).join('\n'), /ready +<1b5b49><62>( |$)/m)
    under.write('q')
    alone.write('q')
    assert.deepEqual(await Promise.all([under.exit, alone.exit]), [0, 0])
    assert.deepEqual(apart(under.terminal, alone.terminal), [], `${what}, at the end`)
  }
})

test('nothing typed as the screen comes back answers a program that waits', async () => {
  writeState({ scene: 'chatsubo', fall: 'heavy' }, SOON)
  const enters = (count: number, ms: number): [string, number][] => Array.from({ length: count }, () => ['\r', ms])
  const cases: Record<string, [string, number][]> = {
    'a no, then Enter': [['n', 0], ['\r', 200]],
    'Enter twice, fast': [['\r', 0], ['\r', 60]],
    'Enter twice': [['\r', 0], ['\r', 150]],
    'Enter held down': [['\r', 0], ['\r', 500], ...enters(30, 33)],
    'a paste with its first mark in two pieces': [['\x1b[20', 0], ['0~rm -rf x\rmore\r\x1b[201~', 80]],
    'a paste with no marks, in pieces': [['one\r', 0], ['two\r', 80]],
    'keys that spell an answer': [...'\x1b]0;yes\r\x07'].map((key): [string, number] => [key, 60]),
    'a click': [['\x1b[<0;5;5M', 0], ['\x1b[<0;5;5m', 120]],
  }
  await Promise.all(
    Object.entries(cases).map(async ([what, typed]) => {
      const under = wrapped(teller('Delete all files? [Y/n] '))
      await until(isTaken(under), `the screen is taken: ${what}`)
      for (const [text, ms] of typed) {
        await new Promise(resolve => setTimeout(resolve, ms))
        under.write(text)
      }
      await still()
      under.write('q')

      assert.equal(await under.exit, 0, what)
      // The program says all that it heard.
      assert.deepEqual(under.raw().match(/<[0-9a-f]+>/g), ['<71>'], what)
    }),
  )
})

test('nor as the program’s own output brings it back, but what the terminal answers goes through', async () => {
  writeState({ scene: 'chatsubo', fall: 'heavy' }, SOON)
  const [node, flag, program] = teller('')
  const asks = `setTimeout(() => process.stdout.write('Allow rm -rf build? [Y/n] \\x1b[6n'), 4000)`
  const under = wrapped([node as string, flag as string, `${program};${asks}`])
  await until(isTaken(under), 'the screen is taken')
  await until(() => under.raw().includes('Allow'), 'the program asks')
  await new Promise(resolve => setTimeout(resolve, 30))
  under.write('\r')
  await new Promise(resolve => setTimeout(resolve, 150))
  under.write('\r')
  await still()
  under.write('q')

  assert.equal(await under.exit, 0)
  const heard = (under.raw().match(/<[0-9a-f]+>/g) ?? []).map(hex => Buffer.from(hex.slice(1, -1), 'hex').toString('latin1'))
  assert.equal(heard.length, 2, JSON.stringify(heard))
  assert.match(heard[0] ?? '', /^\x1b\[\d+;\d+R$/)
  assert.equal(heard[1], 'q')
})

test('a program that ends, or is ended, while the scene has the screen leaves it as it would alone', async () => {
  const quiet = 'printf "\\033[2J\\033[Hhello\\n\\033[33mthere"; '
  const other = 'printf "\\033[?1049h\\033[?25l\\033[2J\\033[Hhello"; '
  const cases: [string, NodeJS.Signals | undefined, number][] = [
    [`${quiet}sleep 4; exit 3`, undefined, 3],
    [`${quiet}exec sleep 30`, 'SIGINT', 130],
    [`${quiet}exec sleep 30`, 'SIGTERM', 143],
    [`${other}exec sleep 30`, 'SIGQUIT', 131],
    [`${other}exec sleep 30`, 'SIGHUP', 129],
  ]
  writeState({ scene: 'chatsubo', fall: 'heavy' }, SOON)
  await Promise.all(
    cases.map(async ([script, signal, status]) => {
      const under = wrapped(['/bin/sh', '-c', script])
      await until(isTaken(under), 'the screen is taken')
      if (signal) {
        process.kill(under.pid, signal)
      }

      assert.equal(await under.exit, status, signal)
      const { terminal } = under
      assert.equal(terminal.buffer.active.type, 'normal', signal)
      assert.match(picture(terminal).at(-1) ?? '', /showing$/, signal)
      assert.doesNotMatch(everything(terminal), DROPS, signal)
      assert.doesNotMatch(everything(terminal), /B A R/, signal)
      assert.equal(/hello\nthere/.test(everything(terminal)), script.startsWith(quiet), signal)
    }),
  )
})

test('a terminal with no second screen keeps its only one', async () => {
  writeState({ scene: 'chatsubo', fall: 'heavy' }, SOON)
  // As `screen` is unless it is told otherwise; and one that saves the cursor and restores it all the same.
  for (const what of ['nothing is done', 'only the cursor is kept']) {
    const under = wrapped(teller('one\r\n'))
    for (const final of ['h', 'l']) {
      under.terminal.parser.registerCsiHandler({ prefix: '?', final }, ([mode]) => {
        if (mode === 1049 && what === 'only the cursor is kept') {
          const { _inputHandler: hand } = (under.terminal as unknown as { _core: { _inputHandler: Record<string, () => void> } })._core
          hand[final === 'h' ? 'saveCursor' : 'restoreCursor']?.()
        }

        return mode === 1049
      })
    }
    await until(() => under.raw().includes('ready'), 'the program starts')
    await new Promise(resolve => setTimeout(resolve, 3000))

    assert.equal(isTaken(under)(), false, what)
    assert.equal(screen(under.terminal)[0]?.trimEnd().split(' ')[0], 'one', what)
    under.write('q')
    assert.equal(await under.exit, 0, what)
    assert.doesNotMatch(everything(under.terminal), DROPS, what)
    // Its answers were for the wrapper, and the program heard none of them.
    assert.deepEqual(under.raw().match(/<[0-9a-f]+>/g), ['<71>'], what)
  }
})

test('in GNU screen, which has one screen, what a program leaves on it stays whole', async () => {
  writeState({ scene: 'chatsubo', fall: 'heavy' }, SOON)
  const text = Array.from({ length: 8 }, (_, row) => `line ${row}\r\n`).join('')
  const under = wrapped(teller(`one\r\n\x1b[?1049h\x1b[2J\x1b[H${text}\x1b[16;1H\x1b[?1049l`), 60, 16, true, { STY: '1.test' })
  for (const final of ['h', 'l']) {
    under.terminal.parser.registerCsiHandler({ prefix: '?', final }, ([mode]) => mode === 1049)
  }
  await until(() => under.raw().includes('ready'), 'the program starts')
  await until(() => dropsOn(under.terminal).count > 5, 'the scene falls')
  for (let look = 0; look < 10; look++) {
    await new Promise(resolve => setTimeout(resolve, 100))
    const rows = screen(under.terminal)
    for (let row = 0; row < 8; row++) {
      assert.ok(rows[row]?.startsWith(`line ${row}`), JSON.stringify(rows[row]))
    }
  }
  under.write('q')
  assert.equal(await under.exit, 0)
  assert.doesNotMatch(everything(under.terminal), DROPS)
})

/**
 * The first run: a place where nothing is kept, so no scene was ever picked or declined, and
 * nothing says that no person is there. Every run above has something kept before it starts.
 */
const first = (name: string) => ({ XDG_CONFIG_HOME: join(scratch, name), CI: '', CLINT_NO_PICKER: '' })
/** What the wrapper says where the picker ended with no scene. */
const UNPICKED = 'clint: no scene was picked, so the program starts without one. To pick one later: clint pick'
const keptIn = (place: { XDG_CONFIG_HOME: string }): unknown =>
  JSON.parse(readFileSync(join(place.XDG_CONFIG_HOME, 'clint', 'state.json'), 'utf8'))
const isOffered = (run: Run): boolean =>
  run.terminal.buffer.active.type === 'alternate' && /no scene is picked yet/.test(screen(run.terminal).join('\n'))
/** The time it takes a person to see the picker: a key that comes sooner is not for it. */
const seen = () => new Promise(resolve => setTimeout(resolve, GLANCE_MS + 200))
/** What reached a `teller`, in hex. */
const heardBy = (run: Run): string => [...run.raw().matchAll(/<(\w+)>/g)].map(([, hex]) => hex).join('')

test('the first time, with nothing kept, the picker opens before the program: Enter keeps the scene and starts the program with it', async () => {
  const place = first('first, kept')
  const under = wrapped(teller('\x1b[2J\x1b[H'), 80, 16, true, place)

  await until(() => isOffered(under), 'the picker opens')
  await seen()
  assert.doesNotMatch(under.raw(), /ready/)
  assert.match(screen(under.terminal)[0] ?? '', /^clint: no scene is picked yet\. Pick one, or press any other key to skip\. /)
  assert.match(screen(under.terminal).at(-1) ?? '', /Enter keeps it   other keys skip /)
  under.write('\x1b[C')
  await until(() => screen(under.terminal).at(-1)?.includes(` ${NAMES[1]} 2/${NAMES.length} `) === true, 'right is the next scene')
  under.write('\r')

  await until(() => /ready/.test(screen(under.terminal).join('\n')), 'the program starts')
  assert.equal(under.terminal.buffer.active.type, 'normal')
  assert.deepEqual(keptIn(place), { scene: NAMES[1], fall: 'normal' })
  await until(() => dropsOn(under.terminal).count > 0, 'the scene falls around it')
  // The picker's keys were its own, and the program's are the program's.
  assert.equal(heardBy(under), '')
  under.write('q')
  assert.equal(await under.exit, 0)
  assert.equal(heardBy(under), '71')
})

test('any other key there starts the program with no scene, which is kept, and the picker does not open again', async () => {
  const place = first('first, skipped')
  const under = wrapped(teller(''), 80, 16, true, place)

  await until(() => isOffered(under), 'the picker opens')
  await seen()
  under.write('n')
  await until(() => under.raw().includes('ready'), 'the program starts')
  assert.deepEqual(keptIn(place), { scene: 'off', fall: 'normal' })
  // It says once how a scene is picked later, before the program has the terminal.
  assert.ok(under.raw().includes(`\x1b[?1049l${UNPICKED}\r\n`))
  assert.ok(under.raw().indexOf(UNPICKED) < under.raw().indexOf('ready'))
  under.write('q')
  assert.equal(await under.exit, 0)
  // The key that skipped never reached the program.
  assert.equal(heardBy(under), '71')

  // From then on, it is the program alone.
  const script = 'printf "one\\ntwo\\n"; exit 5'
  const alone = start('/bin/sh', ['-c', script])
  const again = wrapped(['/bin/sh', '-c', script], 60, 16, true, place)
  assert.equal(await alone.exit, 5)
  assert.equal(await again.exit, 5)
  assert.equal(again.raw(), `${PROBE}${alone.raw()}`)
})

test('keys typed before the picker could open are the program’s: it stays shut, nothing is kept, and they reach the program', async () => {
  const place = first('first, typed ahead')
  const under = wrapped(teller(''), 80, 16, true, place)
  under.write('ab')

  await until(() => heardBy(under) === '6162', 'the program hears them')
  under.write('q')
  assert.equal(await under.exit, 0)
  assert.doesNotMatch(under.raw(), /\x1b\[\?1049h/)
  assert.ok(!existsSync(place.XDG_CONFIG_HOME), 'nothing is kept')
})

test('so are keys typed as the picker opens, before it could be seen: it closes, and nothing is kept', async () => {
  const place = first('first, on their way')
  const under = wrapped(teller(''), 80, 16, true, place)
  await until(() => under.raw().includes('\x1b[?1049h'), 'the picker opens')
  under.write('ab')

  await until(() => heardBy(under) === '6162', 'the program hears them')
  under.write('q')
  assert.equal(await under.exit, 0)
  assert.doesNotMatch(under.raw(), /no scene was picked/)
  assert.ok(!existsSync(place.XDG_CONFIG_HOME), 'nothing is kept')
})

test('the picker stays shut where CI or CLINT_NO_PICKER is set, in a window too small, and inside another wrap: nothing is said, and nothing kept', async () => {
  const script = 'echo it ran; exit 4'
  const shut: [string, Record<string, string>, [number, number]?][] = [
    ['in CI', { CI: 'true' }],
    ['told not to', { CLINT_NO_PICKER: '1' }],
    ['too narrow', {}, [46, 30]],
    ['too short', {}, [100, 11]],
  ]
  for (const [name, more, [columns, rows] = [60, 16]] of shut) {
    const place = { ...first(`first, ${name}`), ...more }
    const alone = start('/bin/sh', ['-c', script], columns, rows)
    const under = wrapped(['/bin/sh', '-c', script], columns, rows, true, place)

    assert.equal(await alone.exit, 4, name)
    assert.equal(await under.exit, 4, name)
    // But for what the wrapper asks the terminal, it is the program alone.
    assert.equal(under.raw(), `${PROBE}${alone.raw()}`, name)
    assert.ok(!existsSync(place.XDG_CONFIG_HOME), `${name}: nothing is kept`)
  }

  // Inside another wrap there is no wrapper at all.
  const place = { ...first('first, wrapped'), CLINT_WRAPPED: '1' }
  const inside = wrapped(['/bin/sh', '-c', script], 60, 16, true, place)
  assert.equal(await inside.exit, 4)
  assert.equal(inside.raw(), 'it ran\r\n')
  assert.ok(!existsSync(place.XDG_CONFIG_HOME), 'wrapped: nothing is kept')
})

test('with no key in its time the picker leaves by itself: the program starts with no scene, and that is kept', async () => {
  const place = first('first, nobody')
  const script = join(scratch, 'first.ts')
  // The wrapper as the command runs it, but for the time the picker waits.
  writeFileSync(
    script,
    `import { wrap } from ${JSON.stringify(join(REPO, 'cli/wrap.ts'))}
     process.exit(await wrap('/bin/sh', ['-c', 'echo it ran; exit 4'], 400))`,
  )
  const under = start(process.execPath, [script], 60, 16, true, place)

  await until(() => isOffered(under), 'the picker opens')
  assert.equal(await under.exit, 4)
  assert.deepEqual(keptIn(place), { scene: 'off', fall: 'normal' })
  // It says that no scene was picked and what to type for one, then the program runs.
  assert.ok(under.raw().endsWith(`\x1b[?1049l${UNPICKED}\r\n${PROBE}it ran\r\n`), under.raw().slice(-300))

  // That was the one time: the next run is the program alone.
  const again = wrapped(['/bin/sh', '-c', 'echo it ran; exit 4'], 60, 16, true, place)
  assert.equal(await again.exit, 4)
  assert.equal(again.raw(), `${PROBE}it ran\r\n`)
})

test('told to stop while the picker shows, the wrapper stops: the program never starts, and nothing is kept', async () => {
  const place = first('first, stopped')
  const under = wrapped(['/bin/sh', '-c', 'echo it ran'], 60, 16, true, place)

  await until(() => isOffered(under), 'the picker opens')
  process.kill(under.pid, 'SIGTERM')
  assert.equal(await under.exit, 143)
  assert.equal(under.terminal.buffer.active.type, 'normal')
  assert.doesNotMatch(everything(under.terminal), /it ran/)
  assert.ok(!existsSync(place.XDG_CONFIG_HOME), 'nothing is kept')
})
