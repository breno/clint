import unicode11 from '@xterm/addon-unicode11'
import headless from '@xterm/headless'
import type { Terminal } from '@xterm/headless'

import type { Showing } from '../adapters/claude-code/hooks/lib/showing.ts'
import type { Depth } from './ink.ts'
import { guard } from './shadow.ts'
import { Stage } from './stage.ts'

/**
 * What the tests stand a stage on: two emulated terminals side by side. One
 * gets everything the stage sends to the terminal; the other gets only the
 * program's own bytes, as if it ran with no wrapper. Whatever the scene does,
 * taking it away must leave the two alike, scrollback and cursor included.
 */

export type RigOptions = {
  columns?: number
  rows?: number
  /** What was on the terminal before the program started, one string a row. */
  before?: string[]
  /** Leave the stage unaware of where the cursor started. */
  isBlind?: boolean
  scene?: Showing
  /** How the terminal takes color; 24-bit where nothing is said. */
  depth?: Depth
  /** Whether the terminal was seen to have a second screen; it was, where nothing is said. */
  hasOther?: boolean
  /** The terminal has one screen, and takes no notice of a program that goes to the other. */
  isOnly?: boolean
  isFar?: boolean
}

/** One thing written to the terminal, and whether the stage wrote it for itself. */
export type Written = { text: string; isOurs: boolean }

export function terminalOf(columns: number, rows: number): Terminal {
  const terminal = new headless.Terminal({
    cols: columns,
    rows,
    scrollback: 2000,
    allowProposedApi: true,
    logLevel: 'off',
  })
  terminal.loadAddon(new unicode11.Unicode11Addon())
  terminal.unicode.activeVersion = '11'
  guard(terminal)

  return terminal
}

/** Writes to an emulator and waits for nothing: the bytes are taken in before this returns. */
export function type(terminal: Terminal, data: string | Uint8Array): void {
  ;(terminal as unknown as { _core: { writeSync(data: string | Uint8Array): void } })._core.writeSync(data)
}

/** Every row a terminal holds, scrollback first, each cell with its text, colors and attributes. */
export function picture(terminal: Terminal): string[] {
  const buffer = terminal.buffer.active
  const cell = buffer.getNullCell()
  const rows: string[] = []
  for (let y = 0; y < buffer.length; y++) {
    const line = buffer.getLine(y)
    let row = ''
    for (let x = 0; x < terminal.cols && line; x++) {
      line.getCell(x, cell)
      const attributes =
        (cell.isBold() ? 'b' : '') +
        (cell.isDim() ? 'd' : '') +
        (cell.isItalic() ? 'i' : '') +
        (cell.isUnderline() ? 'u' : '') +
        (cell.isInverse() ? 'v' : '') +
        (cell.isStrikethrough() ? 's' : '')
      const ink = `${cell.getFgColorMode() >>> 24}:${cell.getFgColor()}`
      const colors = `${ink}/${cell.getBgColorMode() >>> 24}:${cell.getBgColor()}`
      // An erased cell and a written space look alike on a screen, and are not alike to a terminal.
      row += `[${cell.getChars() || '\u2400'} ${colors} ${attributes}]`
    }
    rows.push(row)
  }
  const { coreService } = (terminal as unknown as { _core: { coreService: { isCursorHidden: boolean } } })._core
  const where = `cursor ${buffer.cursorX},${buffer.cursorY} of ${buffer.type}, ${buffer.baseY} rows above`
  rows.push(`${where}, ${coreService.isCursorHidden ? 'hidden' : 'showing'}`)

  return rows
}

/** The parts of the emulator that hold what a program set, which it does not publish. */
type Inside = {
  coreService: { isCursorHidden: boolean; decPrivateModes: object; modes: object }
  _charsetService: { glevel: number }
  _inputHandler: { _curAttrData: Ink }
}
type Ink = { fg: number; bg: number; extended: { underlineStyle: number; underlineColor: number; urlId: number } }
type Screen = { x: number; y: number; scrollTop: number; scrollBottom: number; lines: { get(at: number): { isWrapped: boolean; loadCell(x: number, cell: object): Ink } | undefined } }

/** A color as it reads: after a 24-bit one, the emulator leaves bits of it behind that mean nothing. */
const colorOf = (color: number): number => ((color >>> 24) & 3) === 3 ? color : color & 0xff0000ff
const inkOf = ({ fg, bg, extended }: Ink): string =>
  `${colorOf(fg)}/${colorOf(bg)}/${extended.underlineStyle}/${extended.underlineColor}/${extended.urlId}`

/**
 * All an emulator holds that a program could tell by what it writes next:
 * every cell of both screens and of the scrollback with every attribute, which
 * rows run on, the cursor, the scroll region and the colors, the modes. Each
 * with its place.
 */
function everything(terminal: Terminal): Map<string, string> {
  const inside = (terminal as unknown as { _core: Inside })._core
  const { isCursorHidden, decPrivateModes, modes } = inside.coreService
  const held = new Map([
    ['the screen', terminal.buffer.active.type],
    ['the cursor hidden', String(isCursorHidden)],
    ['the colors set', inkOf(inside._inputHandler._curAttrData)],
    ['the character set', String(inside._charsetService.glevel)],
    ['the modes', JSON.stringify([decPrivateModes, modes])],
  ])
  for (const buffer of [terminal.buffer.normal, terminal.buffer.alternate]) {
    const { x, y, scrollTop, scrollBottom, lines } = (buffer as unknown as { _buffer: Screen })._buffer
    held.set(`${buffer.type}: the cursor`, `${x},${y}`)
    held.set(`${buffer.type}: the region`, `${scrollTop} to ${scrollBottom}`)
    // Only the main screen has rows above it. This emulator may keep one for the other too, out of sight, after a resize.
    const above = buffer.type === 'normal' ? buffer.baseY : 0
    held.set(`${buffer.type}: the rows above`, String(above))
    const cell = buffer.getNullCell()
    for (let at = -above; at < terminal.rows; at++) {
      const line = lines.get(buffer.baseY + at)
      held.set(`${buffer.type} ${at}: runs on`, String(line?.isWrapped))
      for (let column = 0; column < terminal.cols && line; column++) {
        const ink = inkOf(line.loadCell(column, cell))
        held.set(`${buffer.type} ${column},${at}`, `${cell.getChars() || '\u2400'} ${cell.getWidth()} ${ink}`)
      }
    }
  }

  return held
}

/** Everything in which two terminals are not alike, scrollback and the screen not showing included. */
export function apart(one: Terminal, other: Terminal): string[] {
  const [first, second] = [everything(one), everything(other)]

  return [...new Set([...first.keys(), ...second.keys()])].flatMap(place =>
    first.get(place) === second.get(place) ? [] : [`${place} is ${first.get(place)}, not ${second.get(place)}`],
  )
}

/** The text on a terminal's screen, a string a row. */
export function screen(terminal: Terminal): string[] {
  const buffer = terminal.buffer.active

  return Array.from({ length: terminal.rows }, (_, y) =>
    (buffer.getLine(buffer.baseY + y)?.translateToString(true) ?? ''),
  )
}

/** The places where two screens differ, as `x,y`. */
export function differences(one: Terminal, other: Terminal): string[] {
  const [first, second] = [one.buffer.active, other.buffer.active]
  const [a, b] = [first.getNullCell(), second.getNullCell()]
  const places: string[] = []
  for (let y = 0; y < one.rows; y++) {
    for (let x = 0; x < one.cols; x++) {
      first.getLine(first.baseY + y)?.getCell(x, a)
      second.getLine(second.baseY + y)?.getCell(x, b)
      if (a.getChars() !== b.getChars() || a.getFgColor() !== b.getFgColor()) {
        places.push(`${x},${y}`)
      }
    }
  }

  return places
}

export class Rig {
  /** The terminal the stage writes to. */
  readonly real: Terminal
  /** The same terminal, had the program run alone. */
  readonly bare: Terminal
  readonly stage: Stage
  readonly written: Written[] = []
  now = 1000

  constructor(options: RigOptions = {}) {
    const { columns = 40, rows = 10, before = [] } = options
    this.real = terminalOf(columns, rows)
    this.bare = terminalOf(columns, rows)
    for (const terminal of options.isOnly ? [this.real, this.bare] : []) {
      for (const final of ['h', 'l']) {
        terminal.parser.registerCsiHandler({ prefix: '?', final }, ([mode]) => mode === 47 || mode === 1047 || mode === 1049)
      }
    }
    for (const row of before) {
      type(this.real, `${row}\r\n`)
      type(this.bare, `${row}\r\n`)
    }
    const { cursorX, cursorY } = this.real.buffer.active
    this.stage = new Stage({
      columns,
      rows,
      at: options.isBlind ? undefined : { row: cursorY, column: cursorX },
      isDark: true,
      depth: options.depth ?? 'true',
      hasOther: options.hasOther ?? !options.isOnly,
      isOnly: options.isOnly,
      isFar: options.isFar ?? false,
      write: (bytes, isOurs) => {
        const text = typeof bytes === 'string' ? bytes : Buffer.from(bytes).toString('latin1')
        this.written.push({ text, isOurs })
        type(this.real, typeof bytes === 'string' ? bytes : bytes)
      },
    })
    this.stage.show(options.scene ?? { scene: 'chatsubo', fall: 'heavy' })
  }

  /** The program writes this, in one piece. */
  feed(text: string): void {
    const bytes = Buffer.from(text)
    type(this.bare, bytes)
    this.stage.feed(bytes, this.now)
  }

  /** The window changes size: the terminals move what is on them in their own way, then the stage hears of it. */
  resize(columns: number, rows: number): void {
    if (columns === this.real.cols && rows === this.real.rows) {
      return
    }
    this.real.resize(columns, rows)
    this.bare.resize(columns, rows)
    this.stage.resize(columns, rows, this.now)
  }

  /** Time passes, and a frame comes due. */
  tick(ms = 100): void {
    this.now += ms
    this.stage.release(this.now)
    this.stage.tick(this.now)
  }

  /** Lets the scene come back after the screen moved, and paints a frame. */
  settle(): void {
    this.tick(3000)
  }

  /** What the stage wrote for itself since `from`. */
  ours(from = 0): string {
    return this.written
      .slice(from)
      .filter(({ isOurs }) => isOurs)
      .map(({ text }) => text)
      .join('')
  }

  /** What went to the terminal of the program's own, in order. */
  theirs(): string {
    return this.written
      .filter(({ isOurs }) => !isOurs)
      .map(({ text }) => text)
      .join('')
  }

  /** Where the real screen shows something the program did not write. */
  drops(): string[] {
    return differences(this.real, this.bare)
  }
}

/** What to put in `NODE_OPTIONS` for a Node whose clock says it is `at` when it starts, and runs on from there. */
export function startingAt(at: Date): string {
  const code = `const Real = Date, ahead = ${at.getTime()} - Real.now()
    globalThis.Date = class extends Real {
      constructor(...parts) { parts.length === 0 ? super(Real.now() + ahead) : super(...parts) }
      static now() { return Real.now() + ahead }
    }`

  return `--import=data:text/javascript,${encodeURIComponent(code)}`
}
