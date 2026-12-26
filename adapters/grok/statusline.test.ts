import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { after, test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { NAMES, SCENES } from '../claude-code/hooks/scenes.ts'
import { NOTHING } from '../claude-code/hooks/lib/showing.ts'
import { statusOf } from '../agy/strip.ts'
import { statePath, writeState } from '../../cli/state.ts'
import { LINE_LIMIT } from './row.ts'

/**
 * The command as Grok runs it: a process of its own, the session piped in and
 * the row's width in `COLUMNS`. The scene is kept in a folder made for these
 * tests, never in the person's own.
 */

const COMMAND = fileURLToPath(new URL('./statusline.ts', import.meta.url))
const SIGN = '  \u257a\u2501 C H A T S U B O \u2501\u2578   B A R   OPEN'
const SAG = '\u23ba\u23bb\u23bc\u23bd\u23bc\u23bb'

/** What Grok 2.0.25 piped in between turns, and while a turn ran. */
const IDLE = {
  schema_version: 1,
  cwd: '/tmp/demo',
  session_id: 'a8e76cb1-e8ba-4d05-96c5-c18c9eaeb833',
  model: { id: 'grok-4.6', display_name: 'Grok 4.6' },
  workspace: { current_dir: '/tmp/demo' },
  version: '2.0.25',
  trigger: 'refresh_interval',
}
const TURN = {
  ...IDLE,
  prompt_id: '72f04569-a500-4eff-bb14-f461ca88c060',
  turn: { started_at_ms: 1798220023947 },
  trigger: 'state',
}

const config = mkdtempSync(join(tmpdir(), 'clint-grok-'))
process.env.XDG_CONFIG_HOME = config
after(() => rmSync(config, { recursive: true, force: true }))

/**
 * Runs the status line on a session, in a row as wide as given, with a status
 * line command to keep where one is given.
 */
function run(session: unknown, columns: number | string = 116, keep: string[] = [], env: NodeJS.ProcessEnv = {}) {
  const { status, stdout, stderr } = spawnSync(process.execPath, [COMMAND, ...keep], {
    input: typeof session === 'string' ? session : JSON.stringify(session),
    encoding: 'utf8',
    // Nothing of the terminal the tests run in says how light it is, or how it takes color.
    env: {
      ...process.env,
      COLUMNS: String(columns),
      LINES: '1',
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

/** A status line command that says the session and the width it was told. */
const ECHO = [
  process.execPath,
  '-e',
  "process.stdin.on('data', d => console.log('kept ' + JSON.parse(d).session_id + ' ' + process.env.COLUMNS))",
]

test('a scene prints its strip in color, as wide as Grok says the row is', () => {
  writeState({ scene: 'chatsubo', fall: 'normal' })
  const wide = run(IDLE, 116)
  const narrow = run(IDLE, 30)

  assert.deepEqual([wide.status, wide.stderr], [0, ''])
  assert.equal(wide.lines.length, 3)
  assert.equal(plain(wide.lines[0] ?? ''), SIGN)
  assert.match(wide.lines[0] ?? '', /\x1b\[0;1;38;2;255;61;219m/)
  assert.equal(wide.lines[2], '')
  assert.equal(plain(narrow.lines[0] ?? ''), SIGN.slice(0, 30).trimEnd())
  assert.ok(plain(narrow.lines[1] ?? '').length <= 30)

  writeState({ scene: 'xmas', fall: 'normal' })
  assert.equal(plain(run(IDLE, 116).lines[0] ?? ''), SAG.repeat(19))
  assert.equal(plain(run(IDLE, 50).lines[0] ?? ''), SAG.repeat(8))
})

test('the strip is in the colors the terminal takes, and in the terminal\'s own under NO_COLOR', () => {
  writeState({ scene: 'chatsubo', fall: 'normal' })
  const first = (env: NodeJS.ProcessEnv) => run(IDLE, 60, [], env).lines[0] ?? ''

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
  const inks = (env: NodeJS.ProcessEnv) => inksIn(run(IDLE, 80, [], env).lines.join(''))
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

test('no scene prints nothing, which takes the row away', () => {
  writeState(NOTHING)

  assert.deepEqual(run(IDLE), { status: 0, stderr: '', lines: [''] })
  assert.deepEqual(run(TURN), { status: 0, stderr: '', lines: [''] })
})

test('a missing state file prints nothing', () => {
  rmSync(statePath(), { force: true })

  assert.deepEqual(run(IDLE), { status: 0, stderr: '', lines: [''] })
})

test('a state file that does not read as a scene prints nothing', () => {
  mkdirSync(dirname(statePath()), { recursive: true })
  for (const broken of ['{"scene": "xmas"', '', 'null', '[]', '{"scene": "tokyo", "fall": 3}']) {
    writeFileSync(statePath(), broken)

    assert.deepEqual(run(IDLE), { status: 0, stderr: '', lines: [''] }, broken)
  }
  // Not a file at all.
  rmSync(statePath())
  mkdirSync(statePath())

  assert.deepEqual(run(IDLE), { status: 0, stderr: '', lines: [''] })
  rmSync(statePath(), { recursive: true })
})

test('a session that cannot be read still gets the strip', () => {
  writeState({ scene: 'xmas', fall: 'normal' })
  for (const session of ['', 'not a session', 'null', '[]', '{"turn": "soon", "prompt_id": 7}']) {
    const { status, stderr, lines } = run(session, 50)

    assert.deepEqual([status, stderr], [0, ''], session)
    assert.equal(plain(lines[0] ?? ''), SAG.repeat(8), session)
  }
})

test('a row whose width is not said is drawn at the usual one', () => {
  writeState({ scene: 'xmas', fall: 'normal' })
  for (const columns of ['', '0', 'wide', '-4']) {
    const { status, stderr, lines } = run(IDLE, columns)

    assert.deepEqual([status, stderr], [0, ''], columns)
    assert.equal(plain(lines[0] ?? ''), SAG.repeat(13), columns)
  }
})

test('the scene\'s word shows while a turn runs, and only then', () => {
  writeState({ scene: 'chatsubo', fall: 'normal' })
  const word = (session: unknown) => plain(run(session).lines[0] ?? '').slice(SIGN.length)

  for (const session of [TURN, { turn: TURN.turn }, { prompt_id: TURN.prompt_id }]) {
    assert.match(word(session), /^ {3}\S.*\u2026$/)
    assert.ok(SCENES.chatsubo.doing.includes(word(session).trim().replace('\u2026', '')))
  }
  for (const session of [IDLE, {}, { turn: null }, { ...IDLE, trigger: 'state' }]) {
    assert.equal(word(session), '')
  }
})

test('with the words off the strip shows alone, while a turn runs too', () => {
  for (const scene of NAMES) {
    writeState({ scene, fall: 'normal', words: 'off' })
    const text = plain(run(TURN).lines.join(''))

    assert.notEqual(text.trim(), '', scene)
    assert.doesNotMatch(text, /\u2026/, scene)
  }
})

test('no line is longer than Grok keeps: a wide strand is in fewer colors, and ends early', () => {
  writeState({ scene: 'xmas', fall: 'normal' })
  const { status, stderr, lines } = run(TURN, 316)
  const [wire, bulbs] = lines

  assert.deepEqual([status, stderr], [0, ''])
  assert.ok((wire ?? '').length <= LINE_LIMIT && (bulbs ?? '').length <= LINE_LIMIT)
  assert.match(wire ?? '', /38;5;/)
  assert.doesNotMatch(lines.join(''), /38;2;/)
  assert.match(plain(wire ?? ''), /^(?:\u23ba\u23bb\u23bc\u23bd\u23bc\u23bb){25,50} {3}\S.*\u2026$/)
  assert.ok((bulbs ?? '').endsWith('\u25cf\x1b[0m'))
})

test('a status line command to keep is given the same session and width, and prints under the strip', () => {
  writeState({ scene: 'xmas', fall: 'normal' })
  const { status, stderr, lines } = run(IDLE, 48, ECHO)

  assert.deepEqual([status, stderr], [0, ''])
  assert.equal(plain(lines[0] ?? ''), SAG.repeat(8))
  assert.deepEqual(lines.slice(2), [`kept ${IDLE.session_id} 48`, ''])
})

test('with no scene the command to keep prints alone, and one that fails costs nothing', () => {
  writeState(NOTHING)
  const failing = [process.execPath, '-e', "console.error('aloud'); process.exit(3)"]

  assert.deepEqual(run(IDLE, 48, ECHO).lines, [`kept ${IDLE.session_id} 48`, ''])
  assert.deepEqual(run(IDLE, 48, failing), { status: 0, stderr: '', lines: [''] })
  assert.deepEqual(run(IDLE, 48, ['no-such-command-of-clint']), { status: 0, stderr: '', lines: [''] })
})
