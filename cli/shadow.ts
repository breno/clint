import unicode11 from '@xterm/addon-unicode11'
import headless from '@xterm/headless'
import type { IBufferCell, IBufferNamespace, Terminal } from '@xterm/headless'

import { groundOf as openGroundOf } from '../adapters/opencode/paint.ts'
import type { Ground, Surface } from '../adapters/opencode/paint.ts'
import { settingOf } from './sgr.ts'

/**
 * What stands in an open cell: its background as SGR words, all it takes to
 * make a blank like it again, and whether it was never written.
 */
export type Blank = { bg: string; pen: string; isErased: boolean }

/**
 * The cells of the screen as the painter reads them, and the background most
 * of them stand on. A cell nothing may fall on reads as written.
 */
export type Sheet = Surface & { ground: Ground }

/** How far one screen of the emulator can be trusted to match the terminal's. */
type Area = {
  /** The emulator's cursor is where the terminal's is. */
  isCursorKnown: boolean
  /** Per row, 1 where what the terminal shows there is not known. */
  strange: Uint8Array
  /** The screen was cleared while the cursor was unknown: all it takes now is to place the cursor. */
  isCleared: boolean
}

/** The parts of the emulator this reads that it does not publish. */
type Core = {
  writeSync(data: Uint8Array | string): void
  buffer: {
    x: number
    y: number
    ybase: number
    scrollTop: number
    scrollBottom: number
    lines: { get(at: number): { isWrapped: boolean } | undefined }
  }
  /** What does each sequence. The second is for the kind that spares protected cells. */
  _inputHandler: Record<'eraseInLine' | 'eraseInDisplay', (which: { params: number[] }, isSelective: boolean) => void> &
    Record<'setModePrivate' | 'resetModePrivate', (which: { params: number[]; length: number }) => void>
}

const WRITTEN = 1
const SPACE = 32
/** How many of the rows that left the main screen are kept: a larger window shows them again. */
const HISTORY = 500
/** The private modes that go to the other screen and back. */
const SWITCHES: unknown[] = [47, 1047, 1049]
/** F3 with one or more of Shift, Alt, Ctrl and the like held. */
const F3 = /^\x1b\[1;(?:[2-9]|1[0-6])R$/

/**
 * A terminal emulator with no screen, fed everything the program writes, so
 * the wrapper knows which cells are blank and what each stands on.
 *
 * It also keeps count of what it cannot know. The real terminal held text
 * before the program started, and moves text on a resize in ways of its own,
 * so a row counts as known only once the program has cleared it or the
 * terminal made it afresh, with the cursor somewhere certain.
 */
export class Shadow {
  private readonly terminal: Terminal
  private readonly core: Core
  /** The emulator's screens. Kept, for it checks its options each time it is asked for them. */
  private readonly buffer: IBufferNamespace
  private readonly cell: IBufferCell
  private areas: { normal: Area; alt: Area }
  /** The private mode that last switched screens: they differ in what they clear and save. */
  private switchMode = 1049
  private skipsSwitch = false
  /** The screen in use when the last switch was heard of. */
  private wasAlt = false
  /** In the write under way, rows scrolled, or track was lost of what the terminal shows. */
  private hasMoved = false
  /**
   * How many times rows left the main screen for the scrollback, and the count
   * at which the program last saved the cursor on each screen, if it has and
   * it was known then where that was. Terminals differ on whether a saved
   * cursor follows its row up as the screen scrolls, and a cursor the program
   * never saved is nowhere known.
   */
  private gone = 0
  /** How many of the rows last kept are sure to be the last ones in the terminal's scrollback as well. */
  private above = 0
  private savedAt: { normal?: number; alt?: number } = {}
  private sheetNow: Sheet | undefined
  private tailsNow: number[] | undefined
  private avoidsCursor = false
  /**
   * Since the screen was last cleared, something was done on it that the
   * terminal may have done otherwise: an erase, or a cursor saved, with a wrap
   * owed at the right edge.
   */
  hasDoubt = false

  /**
   * The program asked where the cursor is, and has not heard: the row it was
   * in each time, counted from 0, or nothing where that is not certain.
   */
  asked: (number | undefined)[] = []

  /** `isOnly` where the terminal has no other screen, and takes no notice of a program that goes there. */
  constructor(columns: number, rows: number, at?: { row: number; column: number }, isOnly = false) {
    this.terminal = new headless.Terminal({
      cols: columns,
      rows,
      scrollback: HISTORY,
      allowProposedApi: true,
      logLevel: 'off',
    })
    this.terminal.loadAddon(new unicode11.Unicode11Addon())
    this.terminal.unicode.activeVersion = '11'
    const core = (this.terminal as unknown as { _core?: Partial<Core> })._core
    const hand = core?._inputHandler
    const canErase = typeof hand?.eraseInLine === 'function' && typeof hand.eraseInDisplay === 'function'
    if (typeof core?.writeSync !== 'function' || typeof core.buffer?.scrollTop !== 'number' || !canErase) {
      throw new Error('this version of @xterm/headless is not one clint can read')
    }
    this.core = core as Core
    this.buffer = this.terminal.buffer
    this.cell = this.buffer.active.getNullCell()
    this.areas = { normal: lost(rows), alt: lost(rows) }
    guard(this.terminal)
    if (at) {
      // Where the program starts. What is above was there before it; below is taken as empty.
      this.core.writeSync(`\x1b[${at.row + 1};${at.column + 1}H`)
      const { normal } = this.areas
      normal.isCursorKnown = true
      normal.strange.fill(0, at.column > 0 ? at.row + 1 : at.row)
    }
    this.listen()
    if (isOnly) {
      this.stay()
    }
  }

  get columns(): number {
    return this.terminal.cols
  }

  get rows(): number {
    return this.terminal.rows
  }

  get isAlt(): boolean {
    return this.buffer.active.type === 'alternate'
  }

  get cursor(): { x: number; y: number } {
    const { cursorX, cursorY } = this.terminal.buffer.active

    return { x: cursorX, y: cursorY }
  }

  /** The emulator's cursor is where the terminal's is. */
  get isCursorKnown(): boolean {
    return this.area.isCursorKnown
  }

  /**
   * No mode is on that bends where a drawing lands: no origin mode, which
   * changes where rows are counted from, no insert mode, which would push a
   * row along.
   */
  get isSettled(): boolean {
    const { modes } = this.terminal

    return !modes.originMode && !modes.insertMode
  }

  /** The row is full and the cursor hangs off its end: the next character goes to the row below. */
  get owesWrap(): boolean {
    return this.cursor.x >= this.columns
  }

  /**
   * What prints the last cell of the cursor's row again, just as it is, which
   * is how a wrap comes to be owed. Nothing where that cannot be told: a wide
   * character or what is left of one beside it, one of several parts, an
   * underline, whose style is not known.
   */
  get lastCell(): string | undefined {
    const buffer = this.terminal.buffer.active
    const line = buffer.getLine(buffer.baseY + buffer.cursorY)
    const isBesideWide = line?.getCell(this.columns - 2, this.cell)?.getWidth() === 2
    const cell = line?.getCell(this.columns - 1, this.cell)
    if (!cell || isBesideWide || cell.getWidth() !== 1 || cell.isUnderline() || [...cell.getChars()].length !== 1) {
      return undefined
    }

    return `${settingOf([`0${linesOf(cell)}`, penOf(cell)])}${cell.getChars()}`
  }

  /**
   * Whether this, which says where the cursor is, answers the program. F3 with
   * Shift or the like held is the same as an answer from the first row, and is
   * taken for that key where the cursor was in another.
   */
  isAnswer(report: string): boolean {
    if (this.asked.length === 0 || (F3.test(report) && this.asked[0])) {
      return false
    }
    this.asked.shift()

    return true
  }

  /** Every row of the screen is known. */
  get isKnown(): boolean {
    return !this.area.strange.includes(1)
  }

  /** Every row of the screen is known, and nothing on it is in doubt. */
  get isWhole(): boolean {
    return !this.hasDoubt && this.isKnown
  }

  /** What sets the scroll region again, which sends the cursor home. Empty where it is the whole screen. */
  get region(): string {
    const { scrollTop, scrollBottom } = this.core.buffer

    return scrollTop === 0 && scrollBottom === this.rows - 1 ? '' : `\x1b[${scrollTop + 1};${scrollBottom + 1}r`
  }

  /**
   * The terminal's main screen was written again from this one, which it now
   * matches. Where rows went up into its scrollback for that, what is there
   * last is no longer known.
   */
  matched(hasPushed: boolean): void {
    this.above = hasPushed ? 0 : this.above
    this.areas.normal = found(this.rows)
    this.savedAt.normal = undefined
    this.hasDoubt = false
    this.sheetNow = undefined
    this.tailsNow = undefined
  }

  /**
   * What writes the whole screen again on one that was erased: every cell as
   * it is, a blank that was written and one that never was told apart. Nothing
   * where a cell cannot be made again just so: one of several characters, what
   * is left of a wide one, a row that runs on from the one above. Where it need
   * not be `isExact`, those are written as nearly as can be.
   */
  repaint(isExact = true): string | undefined {
    const buffer = this.buffer.active
    let text = ''
    let pen = ''
    /** The column the terminal's cursor is in, where that is certain. */
    let there = -1
    for (let y = 0; y < this.rows; y++) {
      const line = buffer.getLine(buffer.baseY + y)
      if (!line || (isExact && line.isWrapped)) {
        return undefined
      }
      // From the end of a full row the text runs on by itself, and the terminal knows the two for one line.
      there = line.isWrapped && there === this.columns && this.terminal.modes.wraparoundMode ? 0 : -1
      for (let x = 0; x < this.columns; x++) {
        const start = x
        const cell = line.getCell(x, this.cell)
        if (!cell) {
          return undefined
        }
        const [chars, width] = [cell.getChars(), cell.getWidth()]
        const own = settingOf([`0${linesOf(cell)}${cell.isUnderline() ? ';4' : ''}`, penOf(cell)])
        if (chars === '') {
          if (isExact && (width !== 1 || own !== `\x1b[0;${groundOf(cell)}m`)) {
            return undefined
          }
          if (width === 0 || groundOf(cell) === '49') {
            continue
          }
        } else if (width === 2 && x === this.columns - 1) {
          // The window shrank over the middle of it.
          continue
        } else if ((width === 2 && line.getCell(++x, this.cell)?.getWidth() !== 0) || [...chars].length !== 1) {
          if (isExact) {
            return undefined
          }
        }
        // Only a character goes on to the next row by itself: an erase there would take the end of the full one.
        if (there !== start || (start === 0 && chars === '')) {
          text += `\x1b[${y + 1};${start + 1}H`
        }
        if (own !== pen) {
          text += own
          pen = own
        }
        text += chars || '\x1b[X'
        there = /^[ -~]$/.test(chars) ? x + 1 : -1
      }
    }

    return text
  }

  private get screen(): 'normal' | 'alt' {
    return this.isAlt ? 'alt' : 'normal'
  }

  private get area(): Area {
    return this.areas[this.screen]
  }

  /**
   * Takes in what the program wrote. True if it scrolled anything, or left
   * this unable to say what the terminal shows.
   */
  write(bytes: Uint8Array): boolean {
    this.hasMoved = false
    this.sheetNow = undefined
    this.tailsNow = undefined
    this.core.writeSync(bytes)
    this.skipsSwitch = false

    return this.hasMoved
  }

  /**
   * The window changed size: the terminal has moved its text in ways this cannot
   * follow. Returns how many rows at the top of its main screen may now hold
   * something this one does not: the rows it brought back from the scrollback
   * as it grew, but for those known to be here too, or all of them where some
   * are not known or text runs on, which terminals fold and join in ways of
   * their own. Nothing where it is not known how the two compare. `foreign` is
   * what the last change of size returned, if the screen was not written again since.
   */
  resize(columns: number, rows: number, foreign?: number): number | undefined {
    const { normal } = this.buffer
    const { isCursorKnown, strange } = this.areas.normal
    const isCompared = foreign !== undefined || isCursorKnown
    const isOtherWidth = columns !== this.columns
    // By a second change of width a terminal may have folded rows, joined them, and brought back others.
    const isAll = foreign === undefined ? strange.includes(1) || (isOtherWidth && this.runsOn(columns)) : isOtherWidth
    const grown = Math.max(0, rows - this.rows)
    // Text that runs on folds into more rows. With no room above for them this emulator loses count of its rows, and
    // of the one the cursor is in, and falls over later on.
    const { x } = this.core.buffer
    this.terminal.options.scrollback = HISTORY + Math.max(rows, this.rows) * Math.ceil(this.columns / columns)
    // Given the room, it brings a cursor past the end of a full row back onto it.
    this.core.buffer.x = x
    const { baseY } = normal
    // The height by itself first: how many rows that moved up or down can be told only while none is folded.
    this.terminal.resize(this.columns, rows)
    const moved = normal.baseY - baseY
    if (isOtherWidth) {
      this.core.buffer.x = x
      this.terminal.resize(columns, rows)
    }
    this.terminal.options.scrollback = HISTORY
    const known = Math.min(Math.max(0, -moved), this.above)
    if (isAll || !isCompared || foreign || (grown > 0 && -moved !== grown)) {
      // Where the terminal brought back more rows than came back here, which ones it still has above is not known,
      // nor is it as long as they are on its screen: the next ones to go up are among them.
      this.above = 0
    } else {
      this.above = Math.min(HISTORY, Math.max(0, this.above + moved))
    }
    this.areas = { normal: lost(rows), alt: lost(rows) }
    this.savedAt = {}
    this.sheetNow = undefined
    this.tailsNow = undefined
    if (!isCompared) {
      return undefined
    }

    return isAll ? rows : Math.min(rows, (foreign ?? 0) + grown - known)
  }

  /** Whether text runs on from row to row on the main screen or in what is known to be above it, or would at this width. */
  private runsOn(columns: number): boolean {
    const { normal } = this.buffer

    return Array.from({ length: this.above + this.rows }, (_, y) => normal.getLine(normal.baseY - this.above + y)).some(
      line => line?.isWrapped || line?.translateToString(true, columns) !== '',
    )
  }

  /** The open cell at a place, or nothing where the cell is written, styled, or not known. */
  blankAt(x: number, y: number): Blank | undefined {
    if (this.area.strange[y] !== 0) {
      return undefined
    }
    const buffer = this.buffer.active
    const cell = buffer.getLine(buffer.baseY + y)?.getCell(x, this.cell)

    return cell && isOpen(cell)
      ? { bg: groundOf(cell), pen: penOf(cell), isErased: cell.getCode() === 0 }
      : undefined
  }

  /**
   * For each row, the column from which nothing was ever written on it, up to
   * the edge: past the edge where there is none such, or the row is not known.
   */
  tails(): number[] {
    if (this.tailsNow) {
      return this.tailsNow
    }
    const buffer = this.buffer.active
    this.tailsNow = Array.from(this.area.strange, (flag, y) => {
      const line = flag === 0 ? buffer.getLine(buffer.baseY + y) : undefined
      // Erased from its first column, a row would no longer run on from the one above.
      const start = line?.isWrapped ? 1 : 0
      let x = this.columns
      while (line && x > start && isUntouched(line.getCell(x - 1, this.cell))) {
        x--
      }

      // A wide character that lost its second half to an erase would lose the first to this one.
      return line && x > 0 && line.getCell(x - 1, this.cell)?.getWidth() === 2 ? x + 1 : x
    })

    return this.tailsNow
  }

  /** The screen for the painter. A cell reads as written unless a fall may land on it. */
  sheet(avoidsCursor: boolean): Sheet {
    if (this.sheetNow && this.avoidsCursor === avoidsCursor) {
      return this.sheetNow
    }
    const { cols: width, rows: height } = this.terminal
    const buffer = this.terminal.buffer.active
    const char = new Uint32Array(width * height).fill(WRITTEN)
    const bg = new Uint16Array(width * height * 4)
    const { strange } = this.area
    for (let y = 0; y < height; y++) {
      const line = buffer.getLine(buffer.baseY + y)
      if (!line) {
        continue
      }
      for (let x = 0; x < width; x++) {
        const cell = line.getCell(x, this.cell)
        if (!cell) {
          continue
        }
        const at = y * width + x
        const color = cell.getBgColor()
        bg[at * 4] = cell.getBgColorMode() >>> 24
        bg[at * 4 + 1] = (color >>> 16) & 0xffff
        bg[at * 4 + 2] = color & 0xffff
        if (strange[y] === 0 && isOpen(cell)) {
          char[at] = SPACE
        }
      }
    }
    // A cursor off the end of its row shows on the last cell, which is printed again after a drawing.
    if (avoidsCursor || this.owesWrap) {
      char[buffer.cursorY * width + Math.min(buffer.cursorX, width - 1)] = WRITTEN
    }
    this.avoidsCursor = avoidsCursor
    const surface = { width, height, buffers: { char, bg } }
    this.sheetNow = { ...surface, ground: openGroundOf(surface) }

    return this.sheetNow
  }

  /** Every row of the screen as text, for a test to read. */
  text(): string[] {
    const buffer = this.terminal.buffer.active

    return Array.from({ length: this.rows }, (_, y) =>
      (buffer.getLine(buffer.baseY + y)?.translateToString(true) ?? ''),
    )
  }

  /** The rows whose content is not known, for a test to read. */
  strangeRows(): number[] {
    return [...this.area.strange].flatMap((flag, y) => (flag === 0 ? [] : [y]))
  }

  /** Follows the sequences that say something of how far the emulator can be trusted. */
  private listen(): void {
    const { parser } = this.terminal
    const first = (params: (number | number[])[]): number =>
      typeof params[0] === 'number' ? params[0] : 0
    const csi = (final: string, heard: (first: number, second: number) => void) => {
      parser.registerCsiHandler({ final }, params => {
        heard(first(params), typeof params[1] === 'number' ? params[1] : 0)

        // Only listening: the emulator still does what the sequence says.
        return false
      })
    }
    csi('H', () => this.placed())
    csi('f', () => this.placed())
    csi('r', (top, bottom) => {
      // A scroll region that takes sends the cursor home.
      if ((bottom === 0 || bottom > this.rows ? this.rows : bottom) > (top || 1)) {
        this.placed()
      }
    })
    const atEdge = () => {
      this.hasDoubt ||= this.owesWrap
    }
    csi('J', mode => this.erasedScreen(mode))
    // The last to be registered hears first: a clear of the whole screen has the last word.
    for (const final of ['J', 'K', 'X', '@', 'P']) {
      csi(final, atEdge)
    }
    csi('K', mode => this.erasedLine(mode))
    csi('n', what => {
      if (what === 6) {
        // Counted from the top of the region, the row in the answer is another.
        this.asked.push(this.isCursorKnown && !this.terminal.modes.originMode ? this.cursor.y : undefined)
      }
    })
    csi('S', count => {
      // Some terminals keep these rows, and some do not.
      this.above = 0
      this.scrolled(count || 1)
    })
    csi('T', count => this.scrolled(-(count || 1)))
    csi('L', count => this.scrolled(-(count || 1), this.cursor.y))
    csi('M', count => {
      this.above = 0
      this.scrolled(count || 1, this.cursor.y)
    })
    parser.registerEscHandler({ final: 'M' }, () => {
      if (this.cursor.y === this.core.buffer.scrollTop) {
        this.scrolled(-1)
      }

      return false
    })
    parser.registerEscHandler({ final: 'c' }, () => {
      // A full reset: the main screen, empty, the cursor home.
      this.skipsSwitch = this.isAlt
      this.areas = { normal: found(this.rows), alt: found(this.rows) }
      this.savedAt = {}
      this.above = 0
      this.hasDoubt = false

      return false
    })
    for (const final of ['h', 'l']) {
      parser.registerCsiHandler({ prefix: '?', final }, params => {
        for (const mode of params) {
          if (mode === 47 || mode === 1047 || mode === 1049) {
            this.switchMode = mode
          }
          // Two of the modes save the cursor when set, and restore it when reset.
          if (mode === 1048 || mode === 1049) {
            const screen = mode === 1049 && final === 'l' ? 'normal' : this.screen
            if (final === 'h') {
              this.saved(screen)
              if (mode === 1049 && this.isAlt) {
                // Some save this place for the way back, and some keep the one they had.
                this.savedAt.normal = undefined
              }
            } else {
              this.restored(screen)
            }
          }
        }

        return false
      })
    }
    // A soft reset: some forget what was saved, and some do not.
    parser.registerCsiHandler({ intermediates: '!', final: 'p' }, () => {
      this.savedAt = {}

      return false
    })
    const saved = () => {
      atEdge()
      this.saved(this.screen)

      return false
    }
    const restored = () => {
      this.restored(this.screen)

      return false
    }
    parser.registerEscHandler({ final: '7' }, saved)
    parser.registerCsiHandler({ final: 's' }, saved)
    parser.registerEscHandler({ final: '8' }, restored)
    parser.registerCsiHandler({ final: 'u' }, restored)
    this.terminal.buffer.onBufferChange(() => this.switched())
    this.terminal.onScroll(() => {
      if (this.isAlt !== this.wasAlt) {
        // The emulator says this of a switch of screens too, just before it says that.
        return
      }
      this.hasMoved = true
      if (!this.isAlt && this.core.buffer.scrollTop === 0) {
        this.gone++
        const { isCursorKnown, strange } = this.area
        // Out of a region that ends above the foot of the screen, not every terminal keeps the row.
        const isKept = isCursorKnown && strange[0] === 0 && this.region === ''
        this.above = isKept ? Math.min(HISTORY, this.above + 1) : 0
      } else if (!this.isAlt) {
        // tmux and GNU screen keep the rows of any region.
        this.above = 0
      }
      this.scrolled(1)
    })
  }

  /** Keeps the emulator on its only screen, as the terminal stays on its own. Any other mode set along with it still is. */
  private stay(): void {
    for (const [final, name] of [['h', 'setModePrivate'], ['l', 'resetModePrivate']] as const) {
      this.terminal.parser.registerCsiHandler({ prefix: '?', final }, params => {
        if (!params.some(mode => SWITCHES.includes(mode))) {
          return false
        }
        const others = params.filter(mode => typeof mode === 'number' && !SWITCHES.includes(mode)) as number[]
        this.core._inputHandler[name]({ params: others, length: others.length })

        return true
      })
    }
  }

  /** The cursor is saved on a screen. In a place not known now, it is no better known when it comes back. */
  private saved(screen: 'normal' | 'alt'): void {
    this.savedAt[screen] = this.isCursorKnown ? this.gone : undefined
  }

  /**
   * The program restored the cursor on a screen. Where it lands is known only
   * if the program saved it there, in a place that was known, and no row has
   * left the screen since.
   */
  private restored(screen: 'normal' | 'alt'): void {
    if (this.savedAt[screen] !== this.gone) {
      this.areas[screen] = lost(this.rows)
      this.hasMoved = true
    }
  }

  /** The cursor was sent to a place by its row and column. */
  private placed(): void {
    const area = this.area
    if (!area.isCursorKnown) {
      area.isCursorKnown = true
      if (area.isCleared && this.text().every(row => row === '')) {
        area.strange.fill(0)
      }
    }
    area.isCleared = false
  }

  private erasedScreen(mode: number): void {
    const area = this.area
    const { x, y } = this.cursor
    if (mode >= 2 && !this.isAlt) {
      // Clearing may send the main screen to the scrollback, or empty the scrollback.
      this.gone++
    }
    if ((mode >= 2 || (mode === 0 && x === 0 && y === 0)) && !this.isAlt) {
      // GNU screen keeps what is erased from the top down as well. What was there before is not to come back.
      this.above = 0
      this.core._inputHandler.eraseInDisplay({ params: [3] }, false)
    }
    if (mode === 2) {
      this.hasDoubt = false
      if (area.isCursorKnown) {
        area.strange.fill(0)
      } else {
        area.isCleared = true
      }
    } else if (!area.isCursorKnown) {
      return
    } else if (mode === 0) {
      area.strange.fill(0, x === 0 ? y : y + 1)
    } else if (mode === 1) {
      area.strange.fill(0, 0, y)
    }
  }

  private erasedLine(mode: number): void {
    const { x, y } = this.cursor
    if (this.area.isCursorKnown && (mode === 2 || (mode === 0 && x === 0))) {
      this.area.strange[y] = 0
    }
  }

  /**
   * Rows moved within the scroll region, from `top` down: up by `count`, or
   * down where it is negative. The rows that come in empty are known.
   */
  private scrolled(count: number, top = this.core.buffer.scrollTop): void {
    const { strange, isCursorKnown } = this.area
    const { scrollTop, scrollBottom } = this.core.buffer
    if (!isCursorKnown || top < scrollTop || top > scrollBottom) {
      return
    }
    const end = scrollBottom + 1
    const by = Math.min(Math.abs(count), end - top)
    if (count > 0) {
      strange.copyWithin(top, top + by, end)
      strange.fill(0, end - by, end)
    } else {
      strange.copyWithin(top + by, top, end - by)
      strange.fill(0, top, top + by)
    }
  }

  /** The program went to the other screen. */
  private switched(): void {
    this.wasAlt = this.isAlt
    this.hasMoved = true
    if (this.skipsSwitch) {
      this.skipsSwitch = false

      return
    }
    const { normal, alt } = this.areas
    if (this.isAlt) {
      // The cursor comes along. Only the oldest of the three modes leaves the screen as it was.
      alt.isCursorKnown = normal.isCursorKnown
      alt.strange.fill(alt.isCursorKnown && this.switchMode !== 47 ? 0 : 1)
      alt.isCleared = !alt.isCursorKnown && this.switchMode !== 47
      this.hasDoubt &&= this.switchMode === 47
    } else if (this.switchMode !== 1049) {
      // Without a saved cursor to return to, it stays where the other screen left it.
      normal.isCursorKnown &&= alt.isCursorKnown
      if (!normal.isCursorKnown) {
        normal.strange.fill(1)
      }
    }
  }
}

/**
 * This emulator gets one erase wrong: from the top of the screen down to a
 * cursor in the last column. The next row no longer runs on then, and it takes
 * that from another row, or falls over where there is none. It is done here in
 * two that it can do: the cursor's row, all of it, then the rows above with the
 * cursor off that column.
 */
export function guard(terminal: Terminal): void {
  const core = (terminal as unknown as { _core: Core })._core
  for (const prefix of ['', '?']) {
    terminal.parser.registerCsiHandler({ ...(prefix ? { prefix } : {}), final: 'J' }, params => {
      const { buffer, _inputHandler: hand } = core
      const { x } = buffer
      if (params[0] !== 1 || x < terminal.cols - 1 || terminal.cols === 1) {
        return false
      }
      hand.eraseInLine({ params: [2] }, prefix === '?')
      buffer.x = 0
      hand.eraseInDisplay({ params: [1] }, prefix === '?')
      buffer.x = x
      const next = buffer.y + 1 < terminal.rows ? buffer.lines.get(buffer.ybase + buffer.y + 1) : undefined
      if (next) {
        next.isWrapped = false
      }

      return true
    })
  }
}

/** A screen nothing is known of. */
function lost(rows: number): Area {
  return { isCursorKnown: false, strange: new Uint8Array(rows).fill(1), isCleared: false }
}

/** A screen known to be empty, the cursor home. */
function found(rows: number): Area {
  return { isCursorKnown: true, strange: new Uint8Array(rows), isCleared: false }
}

/** A cell a fall may land on: blank, one column wide, with nothing drawn that shows on a blank. */
function isOpen(cell: IBufferCell): boolean {
  const code = cell.getCode()

  return (
    // A cell never written that still carries a color or a weight is what a wide
    // character leaves at the edge it did not fit: nothing written can make one again.
    (code === SPACE || (code === 0 && isBare(cell))) &&
    cell.getWidth() === 1 &&
    cell.getChars().length <= 1 &&
    !cell.isInverse() &&
    !cell.isUnderline() &&
    !cell.isStrikethrough() &&
    !cell.isOverline()
  )
}

/** The cell is as it is on a screen nothing was written on. */
function isUntouched(cell: IBufferCell | undefined): boolean {
  return cell !== undefined && cell.getCode() === 0 && isOpen(cell) && cell.isBgDefault()
}

/** Nothing set on the cell but, at most, its background. */
function isBare(cell: IBufferCell): boolean {
  return (
    cell.isFgDefault() &&
    !cell.isBold() &&
    !cell.isDim() &&
    !cell.isItalic() &&
    !cell.isBlink() &&
    !cell.isInvisible()
  )
}

/**
 * The SGR words that make a blank just like a cell: its background, and what a
 * written space carries that does not show, its color and weight.
 */
function penOf(cell: IBufferCell): string {
  const words: string[] = []
  const flags: [number, string][] = [
    [cell.isBold(), '1'],
    [cell.isDim(), '2'],
    [cell.isItalic(), '3'],
    [cell.isBlink(), '5'],
    [cell.isInvisible(), '8'],
  ]
  for (const [isSet, word] of flags) {
    if (isSet) {
      words.push(word)
    }
  }
  const color = cell.getFgColor()
  if (cell.isFgRGB()) {
    words.push(`38;2;${(color >>> 16) & 0xff};${(color >>> 8) & 0xff};${color & 0xff}`)
  } else if (cell.isFgPalette()) {
    words.push(cell.getFgColorMode() >>> 24 === 1 ? String(color < 8 ? 30 + color : 82 + color) : `38;5;${color}`)
  }
  words.push(groundOf(cell))

  return words.join(';')
}

/** The SGR words of what else shows on a cell, each with a semicolon before it. An underline is not among them. */
function linesOf(cell: IBufferCell): string {
  return `${cell.isInverse() ? ';7' : ''}${cell.isStrikethrough() ? ';9' : ''}${cell.isOverline() ? ';53' : ''}`
}

/** The SGR words that set a cell's own background. */
function groundOf(cell: IBufferCell): string {
  const color = cell.getBgColor()
  if (cell.isBgRGB()) {
    return `48;2;${(color >>> 16) & 0xff};${(color >>> 8) & 0xff};${color & 0xff}`
  }
  if (cell.isBgPalette()) {
    // The first sixteen keep their short spelling, which a theme may color differently.
    return cell.getBgColorMode() >>> 24 === 1
      ? String(color < 8 ? 40 + color : 92 + color)
      : `48;5;${color}`
  }

  return '49'
}
