import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import {
  chmodSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  readlinkSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { Run as OnTerminal } from './dev/screen.ts'

/**
 * The installer, run as a person would run it, in a home folder of its own.
 * It clones this repository as it is committed, from its folder, and the
 * programs it calls are stand-ins that write down how they were called: so
 * nothing here reaches the network, or a real program's settings.
 */

const REPO = fileURLToPath(new URL('..', import.meta.url))
const INSTALLER = join(REPO, 'install.sh')
const scratch = realpathSync(mkdtempSync(join(tmpdir(), 'clint-install-')))

after(() => rmSync(scratch, { recursive: true, force: true }))

type Run = { status: number | null; stdout: string; stderr: string }
/** What a terminal was left showing, row by row, and everything it was sent. */
type Shown = { status: number | null; rows: string[]; raw: string }
/** Each time the sign was drawn: the colors of its seven tubes. */
const FRAME =
  /\x1b\[38;5;(\d+)mc \x1b\[38;5;(\d+)ml \x1b\[38;5;(\d+)mi \x1b\[38;5;(\d+)mn \x1b\[38;5;(\d+)mt \x1b\[38;5;96m[^\x1b]*\x1b\[38;5;(\d+)ms c e n e s   \x1b\[38;5;(\d+)mOPEN/g
type Place = {
  home: string
  /** The clone, where the installer puts it. */
  clone: string
  /** The link to the command. */
  link: string
  /** How the stand-ins were called, a line a call: the folder, then the words. */
  calls: () => string[]
  run: (env?: Record<string, string>) => Run
  /** The same, on a terminal this many columns wide. With a file named, what it says goes there. */
  shown: (columns?: number, env?: Record<string, string>, into?: string) => Promise<Shown>
  /** The linked command, run as the person would. */
  clint: (...words: string[]) => Run
}

/** A stand-in for a program: it writes down its folder and its words, and exits as told. */
function standIn(folder: string, name: string, status = 0): void {
  const path = join(folder, name)
  writeFileSync(path, `#!/bin/sh\nprintf '%s %s %s\\n' "$PWD" ${name} "$*" >> "$CLINT_TEST_CALLS"\nexit ${status}\n`)
  chmodSync(path, 0o755)
}

/** A home folder with nothing in it, and a PATH of git, this Node and the stand-ins named. */
function place(name: string, programs: Record<string, number> = { npm: 0, claude: 0 }): Place {
  const root = join(scratch, name)
  const home = join(root, 'home')
  const tools = join(root, 'tools')
  const log = join(root, 'calls.log')
  mkdirSync(home, { recursive: true })
  mkdirSync(tools)
  symlinkSync(process.execPath, join(tools, 'node'))
  for (const [program, status] of Object.entries(programs)) {
    standIn(tools, program, status)
  }
  const env = {
    HOME: home,
    PATH: `${tools}:/usr/bin:/bin`,
    CLINT_REPO: `file://${REPO}`,
    CLINT_TEST_CALLS: log,
  }
  const ran = (command: string, words: string[], more: Record<string, string> = {}): Run => {
    const { status, stdout, stderr } = spawnSync(command, words, { env: { ...env, ...more }, encoding: 'utf8' })

    return { status, stdout, stderr }
  }
  const link = join(home, '.local', 'bin', 'clint')

  return {
    home,
    clone: join(home, '.local', 'share', 'clint'),
    link,
    calls: () => (existsSync(log) ? readFileSync(log, 'utf8').trim().split('\n') : []),
    run: more => ran('sh', [INSTALLER], more),
    shown: async (columns = 80, more = {}, into) => {
      const words = into === undefined ? [INSTALLER] : ['-c', 'sh "$0" >"$1"', INSTALLER, into]
      const run = new OnTerminal('sh', words, {
        columns,
        rows: 24,
        env: { ...env, TERM: 'xterm-256color', ...more },
        cwd: root,
      })
      const ended = await run.until(() => run.ending !== undefined, 30_000)
      run.kill()
      assert.ok(ended, 'the installer never ended')
      const buffer = run.terminal.buffer.active

      return {
        status: run.ending?.code ?? null,
        rows: Array.from({ length: buffer.length }, (_, y) => buffer.getLine(y)?.translateToString(true) ?? ''),
        raw: run.raw,
      }
    },
    clint: (...words) => ran(link, words),
  }
}

test('it clones, fetches the packages as locked, links the command and adds the plugin to Claude Code', () => {
  const { clone, link, calls, run, clint } = place('first')
  const { status, stdout, stderr } = run()

  assert.equal(status, 0, stderr)
  assert.ok(existsSync(join(clone, 'cli', 'clint.ts')))
  assert.ok(lstatSync(link).isSymbolicLink())
  assert.equal(realpathSync(link), join(clone, 'cli', 'bin', 'clint'))
  assert.deepEqual(calls(), [
    `${join(clone, 'cli')} npm ci --ignore-scripts --omit=dev --no-audit --no-fund`,
    `${process.cwd()} claude plugin install clint --marketplace ${clone}`,
  ])
  assert.match(stdout, /Claude Code: the plugin is added/)
  assert.match(stdout, /start your agent again/)
  assert.match(stdout, /\.local\/bin is not on your PATH/)
  // Programs that are not installed are not spoken of.
  assert.doesNotMatch(stdout, /OpenCode|Antigravity|Grok|Codex:/)

  const version = clint('version')
  assert.equal(version.status, 0, version.stderr)
  assert.match(version.stdout, /^clint \d+\.\d+\.\d+/)
  assert.equal(clint('scene', 'winter', 'heavy').status, 0)
  assert.match(clint('scene').stdout, /winter/)
})

test('run again, it pulls and leaves the rest as it was', () => {
  const { clone, link, calls, run } = place('again')

  assert.equal(run().status, 0)
  const second = run()

  assert.equal(second.status, 0, second.stderr)
  assert.equal(realpathSync(link), join(clone, 'cli', 'bin', 'clint'))
  assert.equal(calls().length, 4)
})

test('a folder that is not a clone is left as it is', () => {
  const { clone, calls, run } = place('taken')
  mkdirSync(clone, { recursive: true })
  writeFileSync(join(clone, 'mine.txt'), 'mine')
  const { status, stderr } = run()

  assert.equal(status, 1)
  assert.match(stderr, /is not a clone of clint/)
  assert.equal(readFileSync(join(clone, 'mine.txt'), 'utf8'), 'mine')
  assert.deepEqual(calls(), [])
})

test('a file where the link goes is left as it is', () => {
  const { home, link, run } = place('file')
  mkdirSync(join(home, '.local', 'bin'), { recursive: true })
  writeFileSync(link, 'mine')
  const { status, stdout } = run()

  assert.equal(status, 0)
  assert.match(stdout, /is not clint's, so it was left as it is/)
  assert.equal(readFileSync(link, 'utf8'), 'mine')
})

test('a link to some other program where the link goes is left as it is', () => {
  for (const kind of ['a program', 'a folder']) {
    const { home, link, run } = place(kind === 'a folder' ? 'other-folder' : 'other-program')
    const theirs = join(home, 'theirs', 'clint')
    mkdirSync(kind === 'a folder' ? theirs : join(home, 'theirs'), { recursive: true })
    if (kind === 'a program') {
      writeFileSync(theirs, 'theirs')
    }
    mkdirSync(join(home, '.local', 'bin'), { recursive: true })
    symlinkSync(theirs, link)
    const { status, stdout } = run()

    assert.equal(status, 0, kind)
    assert.match(stdout, /is not clint's, so it was left as it is/, kind)
    assert.equal(readlinkSync(link), theirs, kind)
    assert.deepEqual(kind === 'a folder' ? readdirSync(theirs) : [], [], kind)
  }
})

test('a link to another clone of clint is taken over', () => {
  const { home, clone, link, run } = place('other-clone')
  mkdirSync(join(home, '.local', 'bin'), { recursive: true })
  symlinkSync(join(home, 'elsewhere', 'clint', 'cli', 'bin', 'clint'), link)
  const { status, stdout } = run()

  assert.equal(status, 0)
  assert.match(stdout, /The clint command is /)
  assert.equal(realpathSync(link), join(clone, 'cli', 'bin', 'clint'))
})

test('CLINT_HOME and CLINT_BIN name other folders, and a folder on the PATH is not remarked on', () => {
  const { home, run } = place('named')
  const clone = join(home, 'elsewhere', 'clint')
  const bin = join(home, 'bin')
  const { status, stdout, stderr } = run({ CLINT_HOME: clone, CLINT_BIN: bin, PATH: `${bin}:${join(home, '..', 'tools')}:/usr/bin:/bin` })

  assert.equal(status, 0, stderr)
  assert.equal(realpathSync(join(bin, 'clint')), join(clone, 'cli', 'bin', 'clint'))
  assert.doesNotMatch(stdout, /not on your PATH/)
})

test('packages that cannot be fetched, and a plugin that cannot be added, are said and are not the end of it', () => {
  const { clone, link, run } = place('failing', { npm: 1, claude: 1 })
  const { status, stdout } = run()

  assert.equal(status, 0)
  assert.match(stdout, /could not be fetched/)
  assert.ok(stdout.includes(`cd ${join(clone, 'cli')} && npm ci --ignore-scripts`))
  assert.match(stdout, /Claude Code: the plugin could not be added/)
  assert.ok(stdout.includes(`claude plugin install clint --marketplace ${clone}`))
  assert.ok(lstatSync(link).isSymbolicLink())
})

test('each other program it finds is told what is left, with the paths to use', () => {
  const { clone, calls, run } = place('others', { npm: 0, opencode: 0, agy: 0, grok: 0, codex: 0 })
  const { status, stdout } = run()

  assert.equal(status, 0)
  assert.ok(stdout.includes(`${clone}/adapters/opencode`))
  assert.ok(stdout.includes(`node ${clone}/adapters/agy/statusline.ts`))
  assert.ok(stdout.includes(`node ${clone}/adapters/grok/statusline.ts`))
  assert.match(stdout, /Codex: start it as `clint wrap codex`/)
  assert.ok(stdout.includes(`codex mcp add clint -- node ${clone}/adapters/codex/footer.ts`))
  assert.doesNotMatch(stdout, /Claude Code/)
  // It tells; it runs none of them.
  assert.deepEqual(
    calls().map(call => call.split(' ')[1]),
    ['npm'],
  )
  for (const path of ['adapters/opencode', 'adapters/agy/statusline.ts', 'adapters/grok/statusline.ts', 'adapters/codex/footer.ts']) {
    assert.ok(existsSync(join(clone, path)), path)
  }
})

test('on a terminal, the chatsubo sign comes on once, above what the installer says', async () => {
  const { shown } = place('sign')
  const { status, rows, raw } = await shown()
  const frames = [...raw.matchAll(FRAME)].map(([, ...inks]) => inks.join(' '))

  assert.equal(status, 0)
  // Dark at first, every tube lit at the end, and on its way there in between.
  assert.equal(frames[0], '53 53 53 53 53 23 94')
  assert.equal(frames.at(-1), '206 206 206 206 206 87 215')
  assert.ok(new Set(frames).size > 10, `${new Set(frames).size} frames that differ`)
  // Each frame was drawn over the last: one sign is left, and under it its reflection.
  assert.deepEqual(rows.slice(0, 3), [
    '  \u257a\u2501 c l i n t \u2501\u2578   s c e n e s   OPEN',
    '     c l i n t      s c e n e s   OPEN',
    '',
  ])
  assert.equal(rows.filter(row => row.includes('c l i n t')).length, 2)
  assert.match(rows[3] ?? '', /^clint is in /)
})

test('the sign is left out where it would not draw well', async () => {
  const { home, shown } = place('plain')
  const kept = join(home, 'said.txt')

  // Where what the installer says is kept in a file, though a terminal is there.
  assert.equal((await shown(80, {}, kept)).status, 0)
  assert.match(readFileSync(kept, 'utf8'), /^clint is in /)
  assert.doesNotMatch(readFileSync(kept, 'utf8'), /\x1b/)
  // Where no color is asked for, on a terminal that takes none, and on one narrower than the sign.
  for (const [columns, env] of [
    [80, { NO_COLOR: '1' }],
    [80, { TERM: 'dumb' }],
    [39, {}],
  ] as const) {
    const { status, rows, raw } = await shown(columns, env)

    assert.equal(status, 0)
    assert.doesNotMatch(raw, /\x1b/, JSON.stringify(env))
    assert.match(rows[0] ?? '', /^clint is in /)
  }
})

test('a Node that is too old stops it before anything is fetched', () => {
  const { home, clone, run } = place('old')
  const old = join(home, 'old')
  mkdirSync(old)
  writeFileSync(join(old, 'node'), '#!/bin/sh\ncase "$1" in --version) echo v20.11.0 ;; *) exit 1 ;; esac\n')
  chmodSync(join(old, 'node'), 0o755)
  const { status, stderr } = run({ PATH: `${old}:/usr/bin:/bin` })

  assert.equal(status, 1)
  assert.match(stderr, /Node 22\.18 or later is needed, and this is v20\.11\.0/)
  assert.ok(!existsSync(clone))
})

test('as root in somebody else’s home it stops before anything is written', { skip: process.getuid?.() === 0 }, () => {
  const { home, clone, link, calls, run } = place('root')
  // Being root is said by a stand-in. /usr is root's, so to this test it is somebody else's.
  const root = join(home, 'root')
  mkdirSync(root)
  writeFileSync(join(root, 'id'), '#!/bin/sh\necho 0\n')
  chmodSync(join(root, 'id'), 0o755)
  const PATH = `${root}:${join(home, '..', 'tools')}:/usr/bin:/bin`
  const { status, stderr } = run({ PATH, HOME: '/usr', CLINT_HOME: clone, CLINT_BIN: join(home, '.local', 'bin') })

  assert.equal(status, 1)
  assert.match(stderr, /this is root, and \/usr is somebody else's home\. Run it as yourself, without sudo/)
  assert.ok(!existsSync(clone) && !existsSync(link))
  assert.deepEqual(calls(), [])

  // Root in a home of its own, as in a container, is no different from anybody else.
  assert.equal(run({ PATH }).status, 0)
  assert.ok(lstatSync(link).isSymbolicLink())
})

test('it fetches from this repository and nowhere else', () => {
  const places = readFileSync(INSTALLER, 'utf8').match(/[a-z]+:\/\/[^\s"'`)}]+/g) ?? []

  assert.deepEqual([...new Set(places)].sort(), [
    'https://github.com/breno/clint',
    'https://raw.githubusercontent.com/breno/clint/main/install.sh',
  ])
})

test('nothing runs until the whole of it has arrived', () => {
  const lines = readFileSync(INSTALLER, 'utf8').trimEnd().split('\n')
  const cut = join(scratch, 'cut.sh')
  // All but the last line, as a download that was cut short would leave it.
  writeFileSync(cut, `${lines.slice(0, -1).join('\n')}\n`)
  const { home, clone, calls } = place('cut')
  const { status } = spawnSync('sh', [cut], { env: { HOME: home, PATH: '/usr/bin:/bin' }, encoding: 'utf8' })

  assert.equal(lines.at(-1), 'main "$@"')
  assert.equal(status, 0)
  assert.ok(!existsSync(clone))
  assert.deepEqual(calls(), [])
})
