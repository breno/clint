import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { after, test } from 'node:test'
import { fileURLToPath } from 'node:url'

import pty from '@lydell/node-pty'

import { Run, leftOn } from './dev/screen.ts'
import { PROGRAMS, isAtLeast, standing } from './doctor.ts'
import { screen } from './rig.ts'

/**
 * `clint doctor` in home folders made up for it. The programs it finds are
 * stand-ins that only say a version, so no real one is started or read.
 */

const REPO = fileURLToPath(new URL('..', import.meta.url))
const CLINT = join(REPO, 'cli', 'clint.ts')
const scratch = realpathSync(mkdtempSync(join(tmpdir(), 'clint-doctor-')))
after(() => rmSync(scratch, { recursive: true, force: true }))

/** A home folder with these files in it, and a PATH of Node and stand-ins, each with what it does when it is run. */
function place(name: string, files: Record<string, string>, programs: Record<string, string>) {
  const home = join(scratch, name, 'home')
  const bin = join(scratch, name, 'bin')
  mkdirSync(home, { recursive: true })
  mkdirSync(bin)
  symlinkSync(process.execPath, join(bin, 'node'))
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(home, path)), { recursive: true })
    writeFileSync(join(home, path), text)
  }
  for (const [program, script] of Object.entries(programs)) {
    writeFileSync(join(bin, program), `#!/bin/sh\n${script}\n`)
    chmodSync(join(bin, program), 0o755)
  }
  const env = {
    HOME: home,
    XDG_CONFIG_HOME: join(home, '.config'),
    CLAUDE_CONFIG_DIR: join(home, '.claude'),
    CODEX_HOME: join(home, '.codex'),
    PATH: `${bin}:/usr/bin:/bin`,
    TERM: 'xterm-256color',
    COLORTERM: 'truecolor',
  }

  return {
    env,
    home,
    run() {
      const { status, stdout, stderr } = spawnSync(process.execPath, [CLINT, 'doctor'], { env, encoding: 'utf8' })
      assert.equal(stderr, '')
      assert.equal(status, 0)

      return stdout
    },
  }
}

/** What it says of one program, its indented lines included. */
function about(name: string, report: string): string[] {
  const lines = report.split('\n')
  const from = lines.findIndex(line => line.startsWith(name))
  const end = lines.findIndex((line, at) => at > from && !line.startsWith('  '))

  return lines.slice(from, end).map(line => line.trim())
}

const VERSIONS = {
  claude: 'echo "2.1.358 (Claude Code)"',
  opencode: 'echo 1.19.6',
  agy: 'echo 1.2.9',
  grok: 'echo "grok 1.0.30 (stable)"',
  codex: 'echo codex-cli 0.166.0',
}

test('versions are compared number by number', () => {
  assert.ok(isAtLeast('22.18.0', '22.18') && isAtLeast('24.0.1', '22.18') && isAtLeast('1.0.10', '1.0.9'))
  assert.ok(!isAtLeast('22.17.9', '22.18') && !isAtLeast('1.0.9', '1.0.10') && !isAtLeast('0.999.0', '1.0.0'))
})

test('a program with two major versions is held to the oldest of its own', () => {
  const { needs = [] } = PROGRAMS.find(({ command }) => command === 'opencode') ?? {}

  assert.equal(standing(needs, '1.19.6'), 'new enough for the plugin (1.14.42 or later)')
  assert.equal(standing(needs, '2.0.22'), 'too old for the plugin (2.0.23 or later)')
  assert.match(standing(needs, '0.9.0'), /^too old for .*, too old for /)
  assert.match(standing(needs, '3.0.0'), /^new enough for .*, new enough for /)
})

test('with nothing installed, it says so and writes nothing', () => {
  const { home, run } = place('bare', {}, {})
  const report = run()

  assert.match(report, /^clint \d+\.\d+\.\d+, in \//)
  assert.match(report, /^Node \d+\.\d+\.\d+: new enough \(22\.18 or later\)$/m)
  assert.match(report, /^Packages for clint wrap: in place$/m)
  assert.match(report, /^Scene: none picked yet, so there is no ~\/\.config\/clint\/state\.json$/m)
  for (const { name, command } of PROGRAMS) {
    assert.ok(report.includes(`\n${name}: no ${command} on the PATH\n`), name)
  }
  assert.match(report, /^Terminal: this did not run on one, so it was asked nothing/m)
  assert.doesNotMatch(report, /\x1b/)
  assert.deepEqual(readdirSync(home), [])
})

test('programs that are there with nothing of clint’s in them', () => {
  const { run } = place('without', { '.claude/settings.json': '{}', '.codex/config.toml': '[mcp_servers.other]\n' }, VERSIONS)
  const report = run()

  assert.match(about('Claude Code', report)[0] ?? '', /^Claude Code 2\.1\.358, \/.*\/bin\/claude$/)
  assert.ok(about('Claude Code', report).includes('plugin: not set in ~/.claude/settings.json'))
  assert.ok(about('OpenCode', report).includes('plugin: not set, since there is no ~/.config/opencode/tui.json'))
  assert.deepEqual(about('Antigravity CLI', report).slice(1), [
    'version: too old for the status line (1.3.3 or later)',
    'plugin, for /clint: not in ~/.gemini/config/plugins/clint',
    'status line: not set, since there is no ~/.gemini/antigravity-cli/settings.json',
  ])
  assert.deepEqual(about('Cursor/Grok Build', report).slice(1), [
    'version: new enough for the status line (1.0.7 or later), too old for the words (1.0.52 or later)',
    'plugin, for /clint: not in ~/.grok/installed-plugins',
    'status line: not set, since there is no ~/.grok/config.toml',
  ])
  assert.deepEqual(about('Codex', report).slice(1, 3), [
    'version: too old for the footer (0.178.0 or later)',
    'footer: not set in ~/.codex/config.toml',
  ])
})

/**
 * A home set up as the READMEs say, with the clone where the installer puts it. The two status
 * lines name the plugin's copy, as the adapters' READMEs do; the main README names the clone's.
 */
const CLONE = '.local/share/clint/adapters'
const setUp = (home: string): Record<string, string> => ({
  [`${CLONE}/opencode/package.json`]: '{}',
  [`${CLONE}/codex/footer.ts`]: '',
  '.config/clint/state.json': '{"scene":"xmas","fall":"heavy"}',
  '.claude/settings.json': '{"enabledPlugins":{"clint@clint":true}}',
  '.config/opencode/tui.json': JSON.stringify({ plugin: ['other', `${home}/${CLONE}/opencode/`] }),
  '.config/opencode/cli.json': JSON.stringify({ plugins: [`${home}/${CLONE}/opencode`] }),
  '.gemini/config/plugins/clint/adapters/agy/statusline.ts': '',
  '.gemini/antigravity-cli/settings.json': JSON.stringify({
    statusLine: { type: 'command', command: 'node ~/.gemini/config/plugins/clint/adapters/agy/statusline.ts' },
  }),
  '.grok/installed-plugins/clint-d9b738cf/adapters/grok/statusline.ts': '',
  '.grok/config.toml':
    '[ui.status_line]\ntype = "command"\ncommand = "node ~/.grok/installed-plugins/clint-d9b738cf/adapters/grok/statusline.ts"\nrefresh_interval = 1\n',
  '.codex/config.toml': `[mcp_servers.clint]\ncommand = "node"\nargs = ["${home}/${CLONE}/codex/footer.ts"]\n`,
})

test('programs set up as the README says', () => {
  const home = join(scratch, 'with', 'home')
  const first = place('with', setUp(home), VERSIONS)
  const report = first.run()

  assert.match(report, /^Scene: xmas\. Fall: heavy\. Kept in ~\/\.config\/clint\/state\.json$/m)
  assert.ok(about('Claude Code', report).includes('plugin: on in ~/.claude/settings.json'))
  // The words turned off are why none show, so it says that too.
  const quiet = place('quiet', { '.config/clint/state.json': '{"scene":"xmas","fall":"heavy","words":"off"}' }, {})
  assert.match(quiet.run(), /^Scene: xmas\. Fall: heavy\. Words: off\. The program keeps its own\. Kept in ~/m)
  assert.ok(about('OpenCode', report).includes('plugin: set in ~/.config/opencode/tui.json'))
  assert.deepEqual(about('Antigravity CLI', report).slice(2), [
    'plugin, for /clint: in ~/.gemini/config/plugins/clint',
    'status line: set in ~/.gemini/antigravity-cli/settings.json',
  ])
  assert.deepEqual(about('Cursor/Grok Build', report).slice(2), [
    'plugin, for /clint: in ~/.grok/installed-plugins/clint-d9b738cf',
    'status line: set in ~/.grok/config.toml',
  ])
  assert.ok(about('Codex', report).includes('footer: set in ~/.codex/config.toml'))
  // OpenCode 2 keeps its plugins in another file.
  const second = place('second', setUp(join(scratch, 'second', 'home')), { opencode: 'echo 2.6.7' })
  assert.ok(about('OpenCode', second.run()).includes('plugin: set in ~/.config/opencode/cli.json'))
})

test('what is set and leads nowhere, is turned off, is commented out, or cannot be read', () => {
  const gone = place(
    'gone',
    {
      '.config/clint/state.json': 'xmas',
      '.claude/settings.json': '{"enabledPlugins":{"clint@clint":false}}',
      '.config/opencode/tui.json': '{\n  // mine\n  "plugin": []\n}',
      '.gemini/antigravity-cli/settings.json': '{"statusLine":{"command":"node ~/old/adapters/agy/statusline.ts"}}',
      '.grok/config.toml': '[ui.status_line]\n# command = "node /x/adapters/grok/statusline.ts"\n[other]\ncommand = "/x/adapters/grok/statusline.ts"\n',
      '.codex/config.toml': '[mcp_servers.clint]\ncommand = "node"\nargs = ["/no/such/adapters/codex/footer.ts"]\n',
    },
    VERSIONS,
  ).run()

  assert.match(gone, /^Scene: off, since ~\/\.config\/clint\/state\.json does not read as one$/m)
  assert.ok(about('Claude Code', gone).includes('plugin: turned off in ~/.claude/settings.json'))
  assert.ok(about('OpenCode', gone).includes('plugin: not checked, since ~/.config/opencode/tui.json is not plain JSON'))
  assert.ok(
    about('Antigravity CLI', gone).includes(
      'status line: set in ~/.gemini/antigravity-cli/settings.json, but ~/old/adapters/agy/statusline.ts is not there',
    ),
  )
  assert.ok(about('Cursor/Grok Build', gone).includes('status line: not set in ~/.grok/config.toml'))
  assert.ok(about('Codex', gone).includes('footer: set in ~/.codex/config.toml, but /no/such/adapters/codex/footer.ts is not there'))
})

test('a program that names no version, and one that never answers', () => {
  const report = place('mute', {}, { opencode: 'echo hello; exit 3', codex: 'exec sleep 60' }).run()

  assert.deepEqual(about('OpenCode', report).slice(1, 3), [
    'version: not checked, since --version named none',
    'plugin: not checked, since its version says which file names it',
  ])
  assert.ok(about('Codex', report).includes('version: not checked, since it did not answer --version in 5 seconds'))
})

test('it asks each program for its version and nothing else', () => {
  const { env, home, run } = place('asked', {}, Object.fromEntries(PROGRAMS.map(({ command }) => [command, `echo "${command} $*" >> "$HOME/calls"; echo 9.9.9`])))
  run()

  assert.equal(env.HOME, home)
  assert.deepEqual(readFileSync(join(home, 'calls'), 'utf8').trim().split('\n').sort(), PROGRAMS.map(({ command }) => `${command} --version`).sort())
})

test('on a terminal, it says what the terminal answered, and leaves it as it was', async () => {
  const { env, home } = place('terminal', {}, {})
  const run = new Run('/bin/sh', ['-c', '"$0" "$1" doctor; stty -a', process.execPath, CLINT], { columns: 100, rows: 60, env, cwd: home })
  assert.ok(await run.until(() => run.ending !== undefined, 10_000))
  const shown = screen(run.terminal).join('\n')

  assert.match(shown, /^Terminal: 100 columns by 60 rows$/m)
  assert.match(shown, /^ {2}colors: 24-bit \(TERM=xterm-256color COLORTERM=truecolor TERM_PROGRAM=\)$/m)
  assert.match(shown, /^ {2}background color: answered\. Scenes are drawn for a dark one$/m)
  assert.match(shown, /^ {2}cursor position: answered$/m)
  assert.match(shown, /(^|\s)icanon(\s|;)/m)
  assert.match(shown, /(^|\s)echo(\s|;)/m)
  assert.deepEqual(leftOn(run.raw), [])
})

test('a color that comes after the cursor’s answer, as in GNU screen, is heard and not left to the shell', async () => {
  const { env, home } = place('late', {}, {})
  const script = '"$0" "$1" doctor; stty raw -echo; echo; echo reading; dd bs=64 count=1 2>/dev/null | od -c'
  const child = pty.spawn('/bin/sh', ['-c', script, process.execPath, CLINT], { cols: 100, rows: 60, cwd: home, env })
  let shown = ''
  let isAnswered = false
  child.onData(text => {
    shown += text
    if (!isAnswered && shown.includes('\x1b[6n')) {
      isAnswered = true
      child.write('\x1b[1;1R')
      setTimeout(() => child.write('\x1b]11;rgb:1010/1010/2020\x1b\\'), 60)
    }
    if (shown.includes('reading')) {
      setTimeout(() => child.write('q'), 100)
    }
  })
  await new Promise(resolve => child.onExit(() => setTimeout(resolve, 100)))

  assert.match(shown, /background color: answered/)
  assert.doesNotMatch(shown, /r {3}g {3}b/)
})

test('on a terminal that answers nothing, it says that after a second', async () => {
  const { env, home } = place('silent', {}, {})
  const child = pty.spawn(process.execPath, [CLINT, 'doctor'], { cols: 100, rows: 60, cwd: home, env: { ...env, CLINT_THEME: 'light' } })
  let shown = ''
  child.onData(text => (shown += text))
  const code = await new Promise(resolve => child.onExit(({ exitCode }) => setTimeout(() => resolve(exitCode), 100)))

  assert.equal(code, 0)
  assert.match(shown, /background color: no answer\. Scenes are drawn for a light one \(CLINT_THEME=light\)/)
  assert.match(shown, /cursor position: no answer\. Under clint wrap, a scene waits until the program clears the screen/)
})
