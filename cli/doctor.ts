import { execFile } from 'node:child_process'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { homedir } from 'node:os'
import { isAbsolute, join, resolve } from 'node:path'

import { describe, describeWords } from '../adapters/claude-code/hooks/lib/showing.ts'
import { depthBy } from './ink.ts'
import { isDarkBy, probe } from './probe.ts'
import { readState, statePath } from './state.ts'
import { WRAPPED, pathOf } from './wrap.ts'

/**
 * `clint doctor`: what there is to know when a scene does not show, in lines
 * to read or to paste into a report. It only reads. It starts each agent it
 * finds once, to ask for its version, and where something cannot be told for
 * sure it says "not checked" and why.
 */

/** The oldest Node that clint runs on. */
export const NODE = '22.18'

/** The oldest version of a program that has what clint needs there, and what that is. */
export type Need = { version: string; what: string }

type Program = {
  /** As the README calls it. */
  name: string
  command: string
  /** The versions in its row under "Needs" in the README, in that order. */
  needs: readonly Need[]
  /** Looks for what the README's steps put in place there. */
  parts: (version: string | undefined) => string[]
}

export const PROGRAMS: readonly Program[] = [
  {
    name: 'Claude Code',
    command: 'claude',
    needs: [{ version: '2.1.331', what: 'the plugin' }],
    parts: () => [
      `plugin: ${claudePlugin()}`,
      'scene: not checked, since Claude Code keeps its own: /clint there says it. The backdrop needs /tui fullscreen',
    ],
  },
  {
    name: 'OpenCode',
    command: 'opencode',
    needs: [
      { version: '1.14.42', what: 'the plugin' },
      { version: '2.0.23', what: 'the plugin' },
    ],
    parts: version => [
      `plugin: ${openCodePlugin(version)}`,
      'scene: not checked, since OpenCode keeps its own: /clint there says it',
    ],
  },
  {
    name: 'Antigravity CLI',
    command: 'agy',
    needs: [{ version: '1.3.3', what: 'the status line' }],
    parts: () => [`plugin, for /clint: ${agyPlugin()}`, `status line: ${agyStatusLine()}`],
  },
  {
    name: 'Cursor/Grok Build',
    command: 'grok',
    needs: [
      { version: '1.0.7', what: 'the status line' },
      { version: '1.0.52', what: 'the words' },
    ],
    parts: () => [`plugin, for /clint: ${grokPlugin()}`, `status line: ${grokStatusLine()}`],
  },
  {
    name: 'Codex',
    command: 'codex',
    needs: [{ version: '0.178.0', what: 'the footer' }],
    parts: () => [
      `footer: ${codexFooter()}`,
      'footer picked in /statusline: not checked, since only Codex knows how it keeps that',
    ],
  },
]

/** How long a program has to say its version. */
const VERSION_MS = 5000
/** How long the terminal has to answer: as long as `clint wrap` gives it. */
const PROBE_MS = 1000
/** How long the color may take after the cursor's answer. */
const LATE_MS = 250

/** Prints it all, and returns 0 whatever it found: this is a report, not a test. */
export async function doctor(version: string): Promise<number> {
  // The terminal first: nothing else may be reading it, and its answers must not land in the report.
  const terminal = await terminalLines()
  const programs = await Promise.all(PROGRAMS.map(programLines))
  const lines = [
    `clint ${version}, in ${short(resolve(import.meta.dirname, '..'))}`,
    `Node ${process.versions.node}: ${isAtLeast(process.versions.node, NODE) ? 'new enough' : 'too old'} (${NODE} or later)`,
    `System: ${process.platform} ${process.arch}`,
    `Packages for clint wrap: ${await packages()}`,
    kept(),
    '',
    ...programs.flat(),
    '',
    ...terminal,
  ]
  process.stdout.write(`${lines.join('\n')}\n`)

  return 0
}

/** Whether what `clint wrap` draws with loads, found out as `clint wrap` does. */
async function packages(): Promise<string> {
  try {
    await import('./session.ts')

    return 'in place'
  } catch {
    return `missing, so it draws nothing. Run: cd ${short(import.meta.dirname)} && npm ci --ignore-scripts`
  }
}

/** The scene that every program shows but the two that keep their own. */
function kept(): string {
  const path = statePath()
  if (!existsSync(path)) {
    return `Scene: none picked yet, so there is no ${short(path)}`
  }
  try {
    JSON.parse(readFileSync(path, 'utf8'))
  } catch {
    return `Scene: off, since ${short(path)} does not read as one`
  }

  const picked = readState()
  const own = picked.words === 'off' ? ` ${describeWords('off')}` : ''

  return `${describe(picked)}${own} Kept in ${short(path)}`
}

async function programLines({ name, command, needs, parts }: Program): Promise<string[]> {
  const path = pathOf(command)
  if (!path) {
    return [`${name}: no ${command} on the PATH`]
  }
  const { version, why } = await versionOf(path)
  const verdict = version ? standing(needs, version) : `not checked, since ${why}`

  return [
    `${name}${version ? ` ${version}` : ''}, ${short(path)}`,
    ...[`version: ${verdict}`, ...parts(version)].map(line => `  ${line}`),
  ]
}

/** Asks a program for its version. One that does not answer in time is stopped. */
function versionOf(path: string): Promise<{ version?: string; why?: string }> {
  return new Promise(done => {
    // Asked for no more than that: neither is to bring itself up to date meanwhile.
    const env = { ...process.env, AGY_CLI_DISABLE_AUTO_UPDATE: 'true', OPENCODE_DISABLE_AUTOUPDATE: '1' }
    const options = { env, timeout: VERSION_MS, killSignal: 'SIGKILL' } as const
    const asked = execFile(path, ['--version'], options, (error, stdout, stderr) => {
      const version = /\d+\.\d+\.\d+/.exec(`${stdout}\n${stderr}`)?.[0]
      const why = error?.killed ? `it did not answer --version in ${VERSION_MS / 1000} seconds` : '--version named none'
      done(version ? { version } : { why })
    })
    // Nothing is typed into it. It may be gone before it is told so.
    asked.stdin?.on('error', () => {})
    asked.stdin?.end()
  })
}

/** Whether a version is this one or a later one, number by number. */
export function isAtLeast(version: string, oldest: string): boolean {
  const [have, want] = [version, oldest].map(text => text.split('.').map(Number))
  for (const [at, number] of (want ?? []).entries()) {
    const own = have?.[at] ?? 0
    if (own !== number) {
      return own > number
    }
  }

  return true
}

/** How a version stands against what is needed. Where a need is of its own major version, only those count. */
export function standing(needs: readonly Need[], version: string): string {
  const major = (text: string) => text.split('.')[0]
  const own = needs.filter(need => major(need.version) === major(version))

  return (own.length > 0 ? own : needs)
    .map(need => `${isAtLeast(version, need.version) ? 'new enough' : 'too old'} for ${need.what} (${need.version} or later)`)
    .join(', ')
}

/** What `look` finds in a settings file, or that it is not in there. A file that does not read is not guessed at. */
function inFile(path: string, look: (text: string) => string | undefined): string {
  try {
    const text = readFileSync(path, 'utf8')

    return (text.trim() && look(text)) || `not set in ${short(path)}`
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return `not set, since there is no ${short(path)}`
    }

    return `not checked, since ${short(path)} ${error instanceof SyntaxError ? 'is not plain JSON' : 'cannot be read'}`
  }
}

/** Whether these words name a file of clint's, and whether that file is there, where they give its whole path. */
function naming(words: string, file: string, where: string): string | undefined {
  const named = words.match(/[^\s'"=,[\]]+/g)?.find(word => word.endsWith(file))
  if (!named) {
    return undefined
  }
  const path = named.replace(/^~(?=\/)/, homedir())

  return isAbsolute(path) && !existsSync(path)
    ? `set in ${short(where)}, but ${short(path)} is not there`
    : `set in ${short(where)}`
}

/** The lines of one section of a TOML file, without its comments. */
function sectionOf(toml: string, name: string): string {
  const lines = toml.split('\n').map(line => line.replace(/(^|\s)#.*$/, '').trim())
  const from = lines.indexOf(`[${name}]`)
  const rest = from < 0 ? [] : lines.slice(from + 1)
  const end = rest.findIndex(line => line.startsWith('['))

  return rest.slice(0, end < 0 ? undefined : end).join('\n')
}

function claudePlugin(): string {
  const path = join(process.env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude'), 'settings.json')

  return inFile(path, text => {
    const isOn = (JSON.parse(text) as { enabledPlugins?: Record<string, unknown> } | null)?.enabledPlugins?.['clint@clint']

    return isOn === undefined ? undefined : `${isOn ? 'on' : 'turned off'} in ${short(path)}`
  })
}

function openCodePlugin(version: string | undefined): string {
  if (!version) {
    return 'not checked, since its version says which file names it'
  }
  const [file, key] = version.startsWith('1.') ? (['tui.json', 'plugin'] as const) : (['cli.json', 'plugins'] as const)
  const path = join(process.env.XDG_CONFIG_HOME || join(homedir(), '.config'), 'opencode', file)

  return inFile(path, text => {
    const named = (JSON.parse(text) as Record<string, unknown> | null)?.[key]
    const words = Array.isArray(named) ? named.flat().filter(word => typeof word === 'string') : []

    return naming(words.map(word => word.replace(/\/$/, '')).join('\n'), '/adapters/opencode', path)
  })
}

function agyPlugin(): string {
  const folder = join(homedir(), '.gemini', 'config', 'plugins', 'clint')

  return `${existsSync(join(folder, 'adapters', 'agy', 'statusline.ts')) ? 'in' : 'not in'} ${short(folder)}`
}

function agyStatusLine(): string {
  const path = join(homedir(), '.gemini', 'antigravity-cli', 'settings.json')

  return inFile(path, text => {
    const command = (JSON.parse(text) as { statusLine?: { command?: unknown } } | null)?.statusLine?.command

    return naming(String(command), '/adapters/agy/statusline.ts', path)
  })
}

function grokPlugin(): string {
  const folder = join(homedir(), '.grok', 'installed-plugins')
  let own: string | undefined
  try {
    // Grok names the folder itself, so clint's is known by what is in it.
    own = readdirSync(folder).find(name => existsSync(join(folder, name, 'adapters', 'grok', 'statusline.ts')))
  } catch {
    // Nothing was ever installed there.
  }

  return own ? `in ${short(join(folder, own))}` : `not in ${short(folder)}`
}

function grokStatusLine(): string {
  const path = join(homedir(), '.grok', 'config.toml')

  return inFile(path, text => naming(sectionOf(text, 'ui.status_line'), '/adapters/grok/statusline.ts', path))
}

function codexFooter(): string {
  const path = join(process.env.CODEX_HOME || join(homedir(), '.codex'), 'config.toml')

  return inFile(path, text => naming(sectionOf(text, 'mcp_servers.clint'), '/adapters/codex/footer.ts', path))
}

/** The terminal as `clint wrap` would find it. */
async function terminalLines(): Promise<string[]> {
  const { env, stdin, stdout } = process
  const depth = { true: '24-bit', 256: 'the nearest of 256', none: 'none, since NO_COLOR is set' }[depthBy(env)]
  const told = (['TERM', 'COLORTERM', 'TERM_PROGRAM'] as const).map(name => `${name}=${env[name] ?? ''}`).join(' ')
  const colors = `  colors: ${depth} (${told})`
  if (!stdin.isTTY || !stdout.isTTY) {
    return ['Terminal: this did not run on one, so it was asked nothing. clint wrap draws nothing here either', colors]
  }
  stdin.setRawMode(true)
  const { at, isDark: isDarkFirst } = await probe(stdin, stdout, PROBE_MS)
  // Inside GNU screen the color comes after the cursor's answer: left unread, it would be typed into the shell.
  const isDark = isDarkFirst ?? (await probe(stdin, stdout, LATE_MS, '')).isDark
  stdin.setRawMode(false)
  const theme = env.CLINT_THEME ? ` (CLINT_THEME=${env.CLINT_THEME})` : ''

  return [
    `Terminal: ${stdout.columns} columns by ${stdout.rows} rows`,
    colors,
    `  background color: ${isDark === undefined ? 'no answer' : 'answered'}. Scenes are drawn for a ${isDarkBy(env, isDark) ? 'dark' : 'light'} one${theme}`,
    `  cursor position: ${at ? 'answered' : 'no answer. Under clint wrap, a scene waits until the program clears the screen'}`,
    ...(env[WRAPPED] ? ['  this ran under clint wrap, where a second clint wrap draws nothing'] : []),
  ]
}

/** A path as a person writes it, and without their name. */
function short(path: string): string {
  const home = homedir()

  return path === home || path.startsWith(`${home}/`) ? `~${path.slice(home.length)}` : path
}
