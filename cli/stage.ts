import { FRAME_MS, NOTHING, backdropOf } from '../adapters/claude-code/hooks/lib/showing.ts'
import type { Showing } from '../adapters/claude-code/hooks/lib/showing.ts'
import { paintFall } from '../adapters/opencode/paint.ts'
import { penOf } from './ink.ts'
import type { Depth } from './ink.ts'
import { Shadow } from './shadow.ts'
import { Stream } from './stream.ts'

/** One cell of the scene on the terminal's screen, and what it took the place of. */
type Drop = { glyph: string; ink: string; bg: string; pen: string; isErased: boolean }

/** One cell to write: where, in which colors, and what. */
type Stroke = { at: number; pen: string; text: string }

export type StageOptions = {
  columns: number
  rows: number
  /** Where the cursor stood when the program started, if the terminal said. */
  at?: { row: number; column: number }
  isDark: boolean
  /** How the terminal takes color. Where it takes none, the scene is drawn faint in the terminal's own. */
  depth: Depth
  /** Writes to the terminal. `isOurs` is false for the program's own bytes, which go as they came. */
  write: (bytes: Uint8Array | string, isOurs: boolean) => void
}

/** How long a piece of output that ends inside a sequence or a block waits for the rest of it. */
export const HOLD_MS = 16
/** How long the scene rests after the screen moved, and after it moved twice in a short while. */
const REST_MS = 300
const LONG_REST_MS = 1000
const CALM_MS = 2000

/**
 * Stands between a program and its terminal. The program's output goes
 * through as it came; around it, the scene's backdrop is painted into the
 * blank cells of the terminal, and taken away before anything can move it.
 *
 * What is painted is only ever on the screen while the terminal is in a state
 * this can put back exactly: between sequences, outside a synchronized block,
 * and any wrap owed at the right edge one it can bring about again. Output
 * that would end that, or move what is on the screen, is held back just long
 * enough for the paint to be erased ahead of it.
 */
export class Stage {
  readonly stream = new Stream()
  readonly shadow: Shadow
  private readonly options: StageOptions
  private showing: Showing = NOTHING
  private painted = new Map<number, Drop>()
  /** What each ink is drawn in: the scenes have a handful between them. */
  private readonly pens = new Map<string, string>()
  /** The program wrote since the last frame: what is painted may have been written over. */
  private isUnsure = false
  /** What goes around a drawing to leave the cursor and colors as the program has them now. */
  private around = { before: '\x1b7', after: '\x1b8' }
  private held: Uint8Array[] = []
  private heldAt = 0
  private heldMoves = false
  private restsUntil = 0
  private stirredAt = -Infinity
  /** When the program's output last went through. */
  private passedAt = -Infinity
  private isFocused = true
  /** Something failed in here: from then on the program's output only passes through. */
  private isBroken = false
  /** What it was that failed, for whoever asks. */
  failure: unknown

  constructor(options: StageOptions) {
    this.options = options
    this.shadow = new Shadow(options.columns, options.rows, options.at)
  }

  /** When held output must be let go, if any is held. */
  get releaseAt(): number | undefined {
    return this.held.length > 0 ? this.heldAt + HOLD_MS : undefined
  }

  /** How many cells of the scene are on the screen. */
  get count(): number {
    return this.painted.size
  }

  /** Something failed in here, and the scene is off for good. */
  get hasFailed(): boolean {
    return this.isBroken
  }

  /** The program wrote this. */
  feed(bytes: Uint8Array, now: number): void {
    if (this.isBroken) {
      this.options.write(bytes, false)

      return
    }
    const isWaiting = this.held.length > 0
    this.heldMoves = this.stream.scan(bytes) || this.heldMoves
    this.held.push(bytes)
    if (this.painted.size > 0 && !this.stream.isOpen && !this.heldMoves) {
      // A frame cut in two by the pipe: the rest is a moment away, and whole it may move nothing.
      if (!isWaiting) {
        this.heldAt = now
      }
      if (now - this.heldAt < HOLD_MS) {
        return
      }
    }
    this.pass(now)
  }

  /** Lets go of whatever output is held, its wait over. */
  release(now: number): void {
    if (this.held.length > 0) {
      this.pass(now)
    }
  }

  /** Sends on what was held: first the erasing, if what is painted cannot stay, then the bytes. */
  private pass(now: number): void {
    const bytes = this.held.length === 1 ? (this.held[0] ?? new Uint8Array()) : joined(this.held)
    let moves = this.heldMoves
    this.held = []
    this.heldMoves = false
    this.passedAt = now
    try {
      moves = this.shadow.write(bytes) || moves
      const stays = !moves && this.isSettled
      if (!stays && this.painted.size > 0) {
        this.draw(this.erasing())
        this.painted.clear()
        moves = true
      }
    } catch (error) {
      this.fail(bytes, error)

      return
    }
    this.options.write(bytes, false)
    try {
      if (moves) {
        this.rest(now)
      } else if (this.painted.size > 0) {
        this.reconcile()
      }
    } catch (error) {
      this.fail(new Uint8Array(), error)
    }
  }

  /** The emulator choked. Take the paint away while its place is still known, and step aside. */
  private fail(bytes: Uint8Array, error: unknown): void {
    this.isBroken = true
    this.failure = error
    if (this.painted.size > 0) {
      this.draw(this.erasing())
      this.painted.clear()
    }
    if (bytes.length > 0) {
      this.options.write(bytes, false)
    }
  }

  /** The screen moved: no painting for a while, longer if it keeps moving. */
  private rest(now: number): void {
    this.restsUntil = now + (now - this.stirredAt < CALM_MS ? LONG_REST_MS : REST_MS)
    this.stirredAt = now
  }

  /** The terminal is in a state a drawing can leave exactly as it found it. */
  private get isSettled(): boolean {
    const { stream, shadow } = this
    const isPlain = stream.isOpen && stream.isCharsetPlain && !stream.isLinked && !stream.hasMargins
    // Where the terminal's own save and restore will not do, putting things back leans on the emulator.
    const canRestore =
      stream.sgr.isSure &&
      (!this.leans || shadow.isCursorKnown) &&
      (!shadow.owesWrap || (stream.isJustPrinted && shadow.lastCell !== undefined))

    return isPlain && shadow.isSettled && canRestore
  }

  /**
   * After output that left the paint in place: forget the cells the program
   * wrote on, and note how to put the cursor back from where it is now.
   */
  private reconcile(): void {
    const { columns } = this.shadow
    for (const [at, drop] of this.painted) {
      const blank = this.shadow.blankAt(at % columns, Math.floor(at / columns))
      if (!blank || blank.pen !== drop.pen || blank.isErased !== drop.isErased) {
        this.painted.delete(at)
      }
    }
    this.isUnsure = true
    this.aim()
  }

  /**
   * The terminal's save and restore of the cursor cannot be used: the slot is
   * the program's, or an underline is set or a wrap owed that some terminals would not bring back.
   */
  private get leans(): boolean {
    return this.stream.holdsSlot || this.stream.sgr.hasUnderline || this.shadow.owesWrap
  }

  /** Notes what must go around a drawing made now. */
  private aim(): void {
    const { stream, shadow } = this
    // Out of sight meanwhile, or a terminal that draws as it reads would show it at every cell.
    const [hide, show] = stream.isCursorShown && stream.isCursorSure ? ['\x1b[?25l', '\x1b[?25h'] : ['', '']
    if (!this.leans) {
      // The terminal's own save and restore: exact, and the slot is free.
      this.around = { before: `${hide}\x1b7`, after: `\x1b8${show}` }

      return
    }
    const { x, y } = shadow.cursor
    const place = shadow.owesWrap ? `${shadow.columns}H${shadow.lastCell}` : `${x + 1}H`
    this.around = { before: hide, after: `\x1b[${y + 1};${place}${stream.sgr.replay()}${show}` }
  }

  /** A frame is due: paint what changed since the last one, if the terminal is free. */
  tick(now: number): void {
    const { scene, fall } = this.showing
    if (this.isBroken || scene === 'off' || this.held.length > 0 || !this.isFree(now)) {
      return
    }
    try {
      const sheet = this.shadow.sheet(this.stream.isCursorShown)
      const ms = Math.floor(now / FRAME_MS) * FRAME_MS
      const { cells, inks } = backdropOf(
        { scene, fall },
        sheet.width,
        sheet.height,
        ms,
        this.options.isDark,
      )
      const next = new Map<number, Drop>()
      const frame = {
        ...sheet,
        setCellWithAlphaBlending: (x: number, y: number, glyph: string, ink: string) => {
          const at = y * sheet.width + x
          // The blank under a drop still up is known: `reconcile` forgets a drop whose blank changed.
          const blank = this.painted.get(at) ?? this.shadow.blankAt(x, y)
          if (blank) {
            next.set(at, { glyph, ink, bg: blank.bg, pen: blank.pen, isErased: blank.isErased })
          }
        },
      }
      paintFall(frame, cells, inks, '', sheet.ground)
      this.aim()
      this.draw(this.strokes(next))
      this.painted = next
      this.isUnsure = false
    } catch (error) {
      this.fail(new Uint8Array(), error)
    }
  }

  /** Nothing stands in the way of painting now. */
  private isFree(now: number): boolean {
    return (
      now >= this.restsUntil &&
      // A row that is full is most often one of many on their way, and the next would move the screen.
      (!this.shadow.owesWrap || now >= this.passedAt + REST_MS) &&
      this.isFocused &&
      this.isSettled &&
      this.shadow.isCursorKnown &&
      !this.stream.hasImages
    )
  }

  /** What to write to get from what is painted to `next`. */
  private strokes(next: Map<number, Drop>): Stroke[] {
    const strokes: Stroke[] = []
    for (const [at, drop] of this.painted) {
      if (!next.has(at)) {
        strokes.push(erased(at, drop))
      }
    }
    for (const [at, drop] of next) {
      const was = this.painted.get(at)
      if (this.isUnsure || !was || was.glyph !== drop.glyph || was.ink !== drop.ink) {
        strokes.push({ at, pen: `0;${this.inkOf(drop.ink)};${drop.bg}`, text: drop.glyph })
      }
    }

    return strokes
  }

  /** Everything painted, taken away. */
  private erasing(): Stroke[] {
    return [...this.painted].map(([at, drop]) => erased(at, drop))
  }

  /** Writes strokes in one piece, and leaves the cursor and colors as they were. */
  private draw(strokes: Stroke[]): void {
    if (strokes.length === 0) {
      return
    }
    const { columns } = this.shadow
    let text = `\x1b[?2026h${this.around.before}`
    let pen = ''
    // Pen by pen, so each color is set once a frame and not once a cell.
    const inOrder = strokes.sort((one, other) =>
      one.pen === other.pen ? one.at - other.at : one.pen < other.pen ? -1 : 1,
    )
    for (const stroke of inOrder) {
      text += `\x1b[${Math.floor(stroke.at / columns) + 1};${(stroke.at % columns) + 1}H`
      if (stroke.pen !== pen) {
        pen = stroke.pen
        text += `\x1b[${pen}m`
      }
      text += stroke.text
    }
    this.options.write(`${text}${this.around.after}\x1b[?2026l`, true)
  }

  /** What an ink is drawn in. With no color to draw in, faint: a backdrop is to stay behind what is read. */
  private inkOf(hex: string): string {
    let pen = this.pens.get(hex)
    if (pen === undefined) {
      pen = penOf(hex, this.options.depth) || '2'
      this.pens.set(hex, pen)
    }

    return pen
  }

  /** The scene to show from now on. Turning it off takes the paint away at once. */
  show(showing: Showing): void {
    this.showing = showing
    if (showing.scene === 'off') {
      this.clear()
    }
  }

  /** The window lost or gained the focus: the scene rests in the background. */
  focus(isFocused: boolean): void {
    this.isFocused = isFocused
    if (!isFocused) {
      this.clear()
    }
  }

  /**
   * The window changed size. The terminal has already moved what was on it,
   * paint included, to places only it knows, so the paint is given up for
   * lost, and nothing is painted until the program has redrawn.
   */
  resize(columns: number, rows: number, now: number): void {
    if (this.held.length > 0) {
      this.pass(now)
    }
    this.painted.clear()
    try {
      this.shadow.resize(columns, rows)
    } catch (error) {
      this.fail(new Uint8Array(), error)
    }
  }

  /** Takes away everything painted. The terminal is then as the program alone left it. */
  clear(): void {
    if (this.painted.size > 0) {
      this.draw(this.erasing())
      this.painted.clear()
    }
  }
}

/** The blank the cell was: erased where it was never written, else a space as it was written. */
function erased(at: number, drop: Drop): Stroke {
  return { at, pen: `0;${drop.pen}`, text: drop.isErased ? '\x1b[X' : ' ' }
}

function joined(pieces: Uint8Array[]): Uint8Array {
  const whole = new Uint8Array(pieces.reduce((length, piece) => length + piece.length, 0))
  let at = 0
  for (const piece of pieces) {
    whole.set(piece, at)
    at += piece.length
  }

  return whole
}
