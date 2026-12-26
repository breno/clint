import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { after, test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { NAMES, SCENES } from '../claude-code/hooks/scenes.ts'
import { NOTHING } from '../claude-code/hooks/lib/showing.ts'
import { statePath, writeState } from '../../cli/state.ts'
import { statusOf } from './strip.ts'

/**
 * The command as agy runs it: a process of its own, the session piped in. The
 * scene is kept in a folder made for these tests, never in the person's own.
 */

const COMMAND = fileURLToPath(new URL('./statusline.ts', import.meta.url))
const SIGN = '  \u257a\u2501 C H A T S U B O \u2501\u2578   B A R   OPEN'
const SAG = '\u23ba\u23bb\u23bc\u23bd\u23bc\u23bb'

const config = mkdtempSync(join(tmpdir(), 'clint-agy-'))
process.env.XDG_CONFIG_HOME = config
after(() => rmSync(config, { recursive: true, force: true }))

/** Runs the status line on a session, with a status line command to keep where one is given. */
function run(session: unknown, keep: string[] = [], env: NodeJS.ProcessEnv = {}) {
  const { status, stdout, stderr } = spawnSync(process.execPath, [COMMAND, ...keep], {
    input: typeof session === 'string' ? session : JSON.stringify(session),
    encoding: 'utf8',
    // Nothing of the terminal the tests run in says how wide or how light it is, or how it takes color.
    env: {
      ...process.env,
      COLUMNS: '',
      COLORFGBG: '',
      CLINT_THEME: '',
      NO_COLOR: '',
      COLORTERM: 'truecolor',
      ...env,
    },
  })

  return { status, stderr, lines: stdout.split('\n') }
}

/** What a terminal shows of a line: its text, without the colors. */
function plain(text: string): string {
  return text.replace(/\x1b\[[0-9;]*m/g, '')
}

/** A status line command that says the width it was told. */
const ECHO = [
  process.execPath,
  '-e',
  "process.stdin.on('data', d => console.log('kept ' + JSON.parse(d).terminal_width))",
]

test('a scene prints its strip in color, as wide as agy says the terminal is', () => {
  writeState({ scene: 'chatsubo', fall: 'normal' })
  const wide = run({ terminal_width: 100, agent_state: 'idle' })
  const narrow = run({ terminal_width: 30, agent_state: 'idle' })

  assert.deepEqual([wide.status, wide.stderr], [0, ''])
  assert.equal(wide.lines.length, 3)
  assert.equal(plain(wide.lines[0] ?? ''), SIGN)
  assert.match(wide.lines[0] ?? '', /\x1b\[0;1;38;2;255;61;219m/)
  assert.equal(wide.lines[2], '')
  assert.equal(plain(narrow.lines[0] ?? ''), SIGN.slice(0, 30).trimEnd())
  assert.ok(plain(narrow.lines[1] ?? '').length <= 30)
})

test('the strip is in the colors the terminal takes, and in the terminal\'s own under NO_COLOR', () => {
  writeState({ scene: 'chatsubo', fall: 'normal' })
  const first = (env: NodeJS.ProcessEnv) => run({ terminal_width: 60 }, [], env).lines[0] ?? ''

  assert.match(first({}), /\x1b\[0;1;38;2;\d+;\d+;\d+m/)
  assert.match(first({ COLORTERM: '' }), /\x1b\[0;1;38;5;\d+m/)
  assert.doesNotMatch(first({ COLORTERM: '' }), /38;2;/)
  const bare = first({ NO_COLOR: '1' })
  assert.doesNotMatch(bare, /38;/)
  assert.equal(plain(bare), SIGN)
})

test('CLINT_THEME settles dark or light, over what the terminal says', () => {
  writeState({ scene: 'winter', fall: 'heavy' })
  const inksIn = (text: string) => new Set(text.match(/38;2;[\d;]+m/g))
  const inks = (env: NodeJS.ProcessEnv) => inksIn(run({ terminal_width: 80 }, [], env).lines.join(''))
  // Every ink a theme has, read off the strip over a quarter of an hour: one moment shows only some of them.
  const all = (isDark: boolean) =>
    new Set(
      Array.from({ length: 900 }, (_, at) => [
        ...inksIn(statusOf({ showing: { scene: 'winter', fall: 'heavy' }, columns: 80, ms: at * 1013, isDark, isWorking: false, conversation: '' })),
      ]).flat(),
    )
  const [dark, light] = [all(true), all(false)]
  const isOf = (some: Set<string>, theme: Set<string>) => some.size > 0 && [...some].every(ink => theme.has(ink))

  assert.deepEqual([...dark].filter(ink => light.has(ink)), [])
  assert.ok(isOf(inks({ CLINT_THEME: 'dark', COLORFGBG: '0;15' }), dark))
  assert.ok(isOf(inks({ CLINT_THEME: 'light', COLORFGBG: '15;0' }), light))
  assert.ok(isOf(inks({ COLORFGBG: '0;15' }), light))
})

test('no scene prints nothing', () => {
  writeState(NOTHING)

  assert.deepEqual(run({ terminal_width: 100 }), { status: 0, stderr: '', lines: [''] })
})

test('a missing state file prints nothing', () => {
  rmSync(statePath(), { force: true })

  assert.deepEqual(run({ terminal_width: 100 }), { status: 0, stderr: '', lines: [''] })
})

test('a state file that does not read as a scene prints nothing', () => {
  mkdirSync(dirname(statePath()), { recursive: true })
  for (const broken of ['{"scene": "xmas"', '', 'null', '[]', '{"scene": "tokyo", "fall": 3}']) {
    writeFileSync(statePath(), broken)

    assert.deepEqual(run({ terminal_width: 100 }), { status: 0, stderr: '', lines: [''] }, broken)
  }
  // Not a file at all.
  rmSync(statePath())
  mkdirSync(statePath())

  assert.deepEqual(run({ terminal_width: 100 }), { status: 0, stderr: '', lines: [''] })
  rmSync(statePath(), { recursive: true })
})

test('a session that cannot be read still gets the strip, at the usual width', () => {
  writeState({ scene: 'xmas', fall: 'normal' })
  for (const session of ['', 'not a session', 'null', '{"terminal_width": "wide"}', '{"terminal_width": 0}']) {
    const { status, stderr, lines } = run(session)

    assert.deepEqual([status, stderr], [0, ''], session)
    assert.equal(plain(lines[0] ?? ''), SAG.repeat(13), session)
  }
})

test('the scene\'s word shows while agy works, and only then', () => {
  writeState({ scene: 'chatsubo', fall: 'normal' })
  const session = { terminal_width: 100, conversation_id: 'one' }
  const word = (state: string) => plain(run({ ...session, agent_state: state }).lines[0] ?? '').slice(SIGN.length)

  for (const state of ['working', 'tool_use']) {
    assert.match(word(state), /^ {3}\S.*\u2026$/, state)
    assert.ok(SCENES.chatsubo.doing.includes(word(state).trim().replace('\u2026', '')), state)
  }
  for (const state of ['idle', 'reviewing', 'authenticating', 'initializing', 'error']) {
    assert.equal(word(state), '', state)
  }
})

test('with the words off the strip shows alone, while agy works too', () => {
  for (const scene of NAMES) {
    writeState({ scene, fall: 'normal', words: 'off' })
    const text = plain(run({ terminal_width: 100, agent_state: 'working' }).lines.join(''))

    assert.notEqual(text.trim(), '', scene)
    assert.doesNotMatch(text, /\u2026/, scene)
  }
})

test('a status line command to keep is given the same session, and prints under the strip', () => {
  writeState({ scene: 'xmas', fall: 'normal' })
  const { status, stderr, lines } = run({ terminal_width: 48 }, ECHO)

  assert.deepEqual([status, stderr], [0, ''])
  assert.equal(plain(lines[0] ?? ''), SAG.repeat(8))
  assert.deepEqual(lines.slice(2), ['kept 48', ''])
})

test('with no scene the command to keep prints alone, and one that fails costs nothing', () => {
  writeState(NOTHING)
  const failing = [process.execPath, '-e', "console.error('aloud'); process.exit(3)"]

  assert.deepEqual(run({ terminal_width: 48 }, ECHO).lines, ['kept 48', ''])
  assert.deepEqual(run({ terminal_width: 48 }, failing), { status: 0, stderr: '', lines: [''] })
  assert.deepEqual(run({ terminal_width: 48 }, ['no-such-command-of-clint']), {
    status: 0,
    stderr: '',
    lines: [''],
  })
})
