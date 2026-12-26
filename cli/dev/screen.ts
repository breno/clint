import { mkdirSync } from 'node:fs'
import { join } from 'node:path'

import pty from '@lydell/node-pty'
import type { IBufferCell, Terminal } from '@xterm/headless'

import { terminalOf, type } from '../rig.ts'

/**
 * A program run on a pseudo-terminal of a given size, with an emulated
 * terminal at the far end: send it keys, and read its screen as cells.
 */

/** One cell of a screen: the character in it, and its colors and attributes. */
export type Glass = { glyph: string; ink: string; ground: string; style: string; width: number }

/** What was on a screen at one moment, row by row, and where its cursor was, on which screen, and whether it showed. */
export type Capture = { columns: number; rows: number; cells: Glass[]; cursor: string }

/** How a program ended. */
export type Ending = { code: number; signal: number }

export type RunOptions = { columns: number; rows: number; env: NodeJS.ProcessEnv; cwd: string }

/** What the emulated terminal answers to a question on its colors: light text on a dark ground. */
const COLORS = { 10: 'rgb:e0e0/e0e0/e0e0', 11: 'rgb:1010/1010/2020' } as const

export const sleep = (ms: number): Promise<void> => new Promise(resolve => setTimeout(resolve, ms))

/**
 * Only what a terminal session has, in a home folder of its own: nothing that
 * tells the program it runs in CI, and none of a person's settings.
 */
export const envOf = (home: string): NodeJS.ProcessEnv => ({
  PATH: process.env.PATH,
  HOME: home,
  XDG_CONFIG_HOME: join(home, '.config'),
  TERM: 'xterm-256color',
  COLORTERM: 'truecolor',
  LANG: 'C.UTF-8',
  SHELL: '/bin/sh',
  USER: 'someone',
  // Or agy puts a newer version in its own place between two looks.
  AGY_CLI_DISABLE_AUTO_UPDATE: 'true',
})

export class Run {
  readonly terminal: Terminal
  readonly pid: number
  /** How it ended, once it has. */
  ending: Ending | undefined
  private readonly child: ReturnType<typeof pty.spawn>
  private readonly pieces: Buffer[] = []

  constructor(command: string, args: string[], options: RunOptions) {
    const { columns, rows, env, cwd } = options
    mkdirSync(cwd, { recursive: true })
    this.terminal = terminalOf(columns, rows)
    this.child = pty.spawn(command, args, {
      name: env.TERM ?? 'xterm-256color',
      cols: columns,
      rows,
      cwd,
      env,
      encoding: null,
    })
    this.pid = this.child.pid
    this.terminal.onData(answer => this.child.write(answer))
    for (const [code, color] of Object.entries(COLORS)) {
      this.terminal.parser.registerOscHandler(Number(code), text => {
        if (text === '?') {
          this.child.write(`\x1b]${code};${color}\x1b\\`)
        }

        return true
      })
    }
    this.child.onData(bytes => {
      const piece = Buffer.from(bytes)
      this.pieces.push(piece)
      type(this.terminal, piece)
    })
    this.child.onExit(({ exitCode, signal }) => {
      // What is still in the pipe comes after the exit is known.
      setTimeout(() => (this.ending = { code: exitCode, signal: signal ?? 0 }), 100)
    })
  }

  /** Everything the terminal was sent, a character a byte. */
  get raw(): string {
    return Buffer.concat(this.pieces).toString('latin1')
  }

  send(keys: string): void {
    this.child.write(keys)
  }

  kill(): void {
    if (!this.ending) {
      this.child.kill('SIGKILL')
    }
  }

  /** Waits until something holds. Says whether it ever did. */
  async until(holds: () => boolean, ms: number): Promise<boolean> {
    const end = performance.now() + ms
    while (!holds()) {
      if (performance.now() > end) {
        return false
      }
      await sleep(20)
    }

    return true
  }

  /** The screen now, or as soon as no frame is half drawn. */
  async capture(): Promise<Capture> {
    await this.until(() => !this.terminal.modes.synchronizedOutputMode, 1000)
    const { terminal } = this
    const buffer = terminal.buffer.active
    const cell = buffer.getNullCell()
    const { coreService } = (terminal as unknown as { _core: { coreService: { isCursorHidden: boolean } } })._core
    const cells: Glass[] = []
    for (let y = 0; y < terminal.rows; y++) {
      const line = buffer.getLine(buffer.baseY + y)
      for (let x = 0; x < terminal.cols; x++) {
        line?.getCell(x, cell)
        cells.push(glassOf(cell))
      }
    }

    return {
      columns: terminal.cols,
      rows: terminal.rows,
      cells,
      cursor: `${buffer.cursorX},${buffer.cursorY} ${buffer.type}, ${coreService.isCursorHidden ? 'hidden' : 'showing'}`,
    }
  }

  /** Sends keys one after another, each if the last did not end it. Says whether it ended. */
  async quit(keys: string[], ms = 10_000): Promise<boolean> {
    for (const key of keys) {
      if (!this.ending) {
        this.send(key)
        await this.until(() => this.ending !== undefined, 700)
      }
    }

    return this.until(() => this.ending !== undefined, ms)
  }
}

function glassOf(cell: IBufferCell): Glass {
  const style =
    (cell.isBold() ? 'b' : '') +
    (cell.isDim() ? 'd' : '') +
    (cell.isItalic() ? 'i' : '') +
    (cell.isUnderline() ? 'u' : '') +
    (cell.isInverse() ? 'v' : '') +
    (cell.isInvisible() ? 'h' : '') +
    (cell.isStrikethrough() ? 's' : '')
  const color = (isRgb: boolean, isDefault: boolean, value: number): string =>
    isDefault ? '' : isRgb ? `#${value.toString(16).padStart(6, '0')}` : String(value)

  return {
    glyph: cell.getChars(),
    ink: color(cell.isFgRGB(), cell.isFgDefault(), cell.getFgColor()),
    ground: color(cell.isBgRGB(), cell.isBgDefault(), cell.getBgColor()),
    style,
    width: cell.getWidth(),
  }
}

/** The text of a capture, a string a row. */
export function textOf({ columns, rows, cells }: Capture): string[] {
  return Array.from({ length: rows }, (_, y) =>
    cells
      .slice(y * columns, (y + 1) * columns)
      .map(({ glyph, width }) => (width === 0 ? '' : glyph || ' '))
      .join('')
      .trimEnd(),
  )
}

/** Shows a capture in the log, with a frame around it. */
export function print(title: string, capture: Capture): void {
  const rule = '-'.repeat(capture.columns)
  const body = textOf(capture).map(row => `|${row}`)
  process.stdout.write(`\n${title} (cursor ${capture.cursor})\n+${rule}\n${body.join('\n')}\n+${rule}\n\n`)
}

/**
 * What a program left turned on in the terminal, from all it wrote: the other
 * screen, the mouse, pasting in brackets, reports of the focus, a hidden
 * cursor, keys told another way. Empty where it left the terminal as it was.
 */
export function leftOn(raw: string): string[] {
  const modes = new Map<string, boolean>()
  for (const [, numbers, how] of raw.matchAll(/\x1b\[\?([\d;]+)([hl])/g)) {
    for (const mode of (numbers ?? '').split(';')) {
      modes.set(mode, how === 'h')
    }
  }
  const NAMES: Record<string, string> = {
    '1': 'cursor keys', '9': 'mouse', '1000': 'mouse', '1001': 'mouse', '1002': 'mouse', '1003': 'mouse',
    '1005': 'mouse', '1006': 'mouse', '1015': 'mouse', '1016': 'mouse', '1004': 'focus reports',
    '47': 'other screen', '1047': 'other screen', '1049': 'other screen', '2004': 'bracketed paste',
    '2026': 'synchronized output', '2031': 'color scheme reports',
  }
  const left = [...modes].flatMap(([mode, isOn]) => {
    if (mode === '25') {
      return isOn ? [] : ['cursor hidden (?25)']
    }

    return isOn && NAMES[mode] ? [`${NAMES[mode]} (?${mode})`] : []
  })
  let pushed = 0
  for (const [, how, count] of raw.matchAll(/\x1b\[([<>])(\d*)[\d;]*u/g)) {
    pushed = how === '>' ? pushed + 1 : Math.max(0, pushed - Number(count || 1))
  }
  if (pushed > 0) {
    left.push(`${pushed} keyboard mode(s) pushed`)
  }
  const otherKeys = [...raw.matchAll(/\x1b\[>4(?:;(\d*))?m/g)].at(-1)?.[1]
  if (otherKeys && otherKeys !== '0') {
    left.push(`modifyOtherKeys ${otherKeys}`)
  }

  return left.sort()
}

/** Bytes as a log can show them. */
export function shown(raw: string): string {
  return raw.replace(/[^\x20-\x7e]/g, at =>
    at === '\x1b' ? '\\e' : at === '\r' ? '\\r' : at === '\n' ? '\\n' : `\\x${at.charCodeAt(0).toString(16).padStart(2, '0')}`,
  )
}
