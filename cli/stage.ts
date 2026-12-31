import { FRAME_MS, NOTHING, backdropOf, stripOf, stripRowsOf } from '../adapters/claude-code/hooks/lib/showing.ts'
import type { Showing } from '../adapters/claude-code/hooks/lib/showing.ts'
import { SCENES } from '../adapters/claude-code/hooks/scenes.ts'
import { paintFall, paintStrip } from '../adapters/opencode/paint.ts'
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
  /** The terminal was seen to have a second screen, and to come back from it as it was. */
  hasOther?: boolean
  /** The terminal was seen to have no second screen, and to take no notice of a program that goes there. */
  isOnly?: boolean
  /** The terminal is at the far end of a network: it may have a new size for a while before this hears of it. */
  isFar?: boolean
  /** Writes to the terminal. `isOurs` is false for the program's own bytes, which go as they came. */
  write: (bytes: Uint8Array | string, isOurs: boolean) => void
}

/** How long a piece of output that ends inside a sequence or a block waits for the rest of it. */
export const HOLD_MS = 16
/** How long the scene rests after the screen moved, and after it moved twice in a short while. */
const REST_MS = 300
const LONG_REST_MS = 1000
const CALM_MS = 2000
/** How long the window has to keep its size before the main screen is written again: one that is dragged changes at every step. */
export const SIZED_MS = 300
/** How long the scene moves once it has the whole screen. Then it holds still, which costs nothing. */
export const STILL_MS = 5 * 60_000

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
 *
 * After a while with no key and no output the scene can also take the whole
 * screen, until either comes. From the main screen it goes to the terminal's
 * other one, and the terminal keeps what was there. From the other screen there
 * is nowhere to go, so the program's cells are written again afterwards; where
 * one of them could not be written just as it was, the screen is not taken.
 */
export class Stage {
  readonly stream: Stream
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
  /** Where the text of each row ends on the screen as it is now, if that is sure. */
  private tails: number[] = []
  private held: Uint8Array[] = []
  private heldAt = 0
  private heldMoves = false
  private restsUntil = 0
  private stirredAt = -Infinity
  /** When the program's output last went through. */
  private passedAt = -Infinity
  private isFocused = true
  /** How long it has to be quiet before the scene takes the whole screen; 0 for never. */
  private idleMs = 0
  /** Since when there was no key and no output. The next frame due says, where nothing is here. */
  private quietSince: number | undefined
  /** The scene has the whole screen: since when, and what gives it back. `isOther` where that is the terminal's other one. */
  private cover: { since: number; back: string; isOther: boolean } | undefined
  /**
   * The window changed size, and the main screen is still to be written again:
   * how many of the terminal's rows go up into the scrollback first.
   */
  private mending: number | undefined
  /** When the window last changed size. */
  private sizedAt = -Infinity
  /**
   * Paint has been on the main screen. A change of size may have taken some of it
   * to the scrollback, which a larger window brings back. And cells it was wiped
   * from still count as text to tmux, which folds a row by them. So from then on
   * the screen is written again after every change of size, scene or no scene.
   */
  private isLittered = false
  /** Something failed in here: from then on the program's output only passes through. */
  private isBroken = false
  /** What it was that failed, for whoever asks. */
  failure: unknown

  constructor(options: StageOptions) {
    this.options = options
    this.stream = new Stream(options.isOnly)
    this.shadow = new Shadow(options.columns, options.rows, options.at, options.isOnly)
  }

  /** When held output must be let go, if any is held. */
  get releaseAt(): number | undefined {
    return this.held.length > 0 ? this.heldAt + HOLD_MS : undefined
  }

  /** How many cells of the scene are on the screen. */
  get count(): number {
    return this.painted.size
  }

  /** The scene has the whole screen. */
  get isCovered(): boolean {
    return this.cover !== undefined
  }

  /** Something failed in here, and the scene is off for good. */
  get hasFailed(): boolean {
    return this.isBroken
  }

  /** The program wrote this. */
  feed(bytes: Uint8Array, now: number): void {
    if (this.isBroken) {
      // What the program sets and asks still counts, for its keys and for the way out.
      this.stream.scan(bytes)
      this.options.write(bytes, false)

      return
    }
    this.quietSince = undefined
    if (this.cover) {
      // The work goes on: its screen first, then what it wrote.
      this.clear()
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
      this.mend(now)
    } catch (error) {
      this.fail(new Uint8Array(), error)
    }
  }

  /** The emulator choked. Take the paint away while its place is still known, and step aside. */
  private fail(bytes: Uint8Array, error: unknown): void {
    this.isBroken = true
    this.failure = error
    this.clear()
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
    // Where the terminal's own save and restore will not do, putting things back leans on the emulator.
    return this.isPlain && (!this.leans || this.shadow.isCursorKnown)
  }

  /** Nothing the program set bends what is written now, and all of it can be set again. */
  private get isPlain(): boolean {
    const { stream, shadow } = this
    const isBetween = stream.isOpen && stream.isCharsetPlain && !stream.isLinked && !stream.hasMargins
    const canRestore = stream.sgr.isSure && (!shadow.owesWrap || (stream.isJustPrinted && shadow.lastCell !== undefined))

    return isBetween && shadow.isSettled && canRestore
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

  /** Has the cursor out of sight meanwhile, or a terminal that draws as it reads would show it at every cell. */
  private get veil(): [hide: string, show: string] {
    return this.stream.isCursorShown && this.stream.isCursorSure ? ['\x1b[?25l', '\x1b[?25h'] : ['', '']
  }

  /** Notes what must go around a drawing made now. */
  private aim(): void {
    this.tails = this.stream.hasStrange ? [] : this.shadow.tails()
    const [hide, show] = this.veil
    if (!this.leans) {
      // The terminal's own save and restore: exact, and the slot is free.
      this.around = { before: `${hide}\x1b7`, after: `\x1b8${show}` }

      return
    }
    this.around = { before: hide, after: `${this.placing()}${show}` }
  }

  /** What puts the cursor and the colors where the program has them, from wherever they are. */
  private placing(): string {
    const { shadow, stream } = this
    const { x, y } = shadow.cursor
    const place = shadow.owesWrap ? `${shadow.columns}H${shadow.lastCell ?? ''}` : `${x + 1}H`

    return `\x1b[${y + 1};${place}${stream.sgr.replay()}`
  }

  /** A frame is due: paint what changed since the last one, if the terminal is free. */
  tick(now: number): void {
    const { scene, fall } = this.showing
    if (this.isBroken || this.held.length > 0) {
      return
    }
    try {
      this.mend(now)
      if (scene === 'off') {
        return
      }
      this.quietSince ??= now
      if (this.cover || this.takes(now)) {
        this.fill(now)

        return
      }
      if (!this.isFree(now)) {
        return
      }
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
      this.isLittered ||= next.size > 0 && !this.shadow.isAlt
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

  /** Takes the whole screen for the scene, if it has been quiet for long enough and it can be given back. */
  private takes(now: number): boolean {
    if (this.idleMs === 0 || now - (this.quietSince ?? now) < this.idleMs) {
      return false
    }
    // Where it cannot be, nothing changes until there is a key or output: no need to ask at every frame.
    this.quietSince = now
    const { stream, shadow } = this
    if (!this.isFree(now) || !stream.isCursorSure || stream.isLost || stream.isAlt !== shadow.isAlt) {
      return false
    }
    const isOther = !shadow.isAlt && !stream.isAway
    const back = isOther ? this.returning() : this.repainting()
    if (back === undefined) {
      return false
    }
    // What the scene has in the blank cells goes first: the screen is given back without it.
    this.clear()
    this.cover = { since: now, back, isOther }
    // An answer that has not come by now never will.
    shadow.asked = []
    // Out of sight, the cursor stays where the program has it: which rows a window that shrinks loses goes by that.
    const { x, y } = shadow.cursor
    this.around = { before: '', after: `\x1b[${y + 1};${x + 1}H` }
    const hide = stream.isCursorShown ? '\x1b[?25l' : ''
    const enter = `${hide}${isOther ? '\x1b[?1049h' : ''}${this.emptying()}${this.around.after}`
    this.options.write(`\x1b[?2026h${enter}\x1b[?2026l`, true)

    return true
  }

  /**
   * Empties the screen in the terminal's own background: the first row, then
   * the rest. Clearing it whole would add to the scrollback on some.
   */
  private emptying(): string {
    return `\x1b[0m\x1b[1;1H\x1b[2K${this.shadow.rows > 1 ? '\x1b[2;1H\x1b[J' : ''}`
  }

  /**
   * What gives the main screen back from the other one. The terminal kept it,
   * and brings back the cursor it saved on the way, for which the slot has to
   * be free. The other screen is left empty.
   */
  private returning(): string | undefined {
    const { stream, shadow } = this
    if (!this.options.hasOther || stream.holdsSlot || !stream.isAltPlain) {
      return undefined
    }
    const isPlacing = this.leans || shadow.region !== ''
    if (isPlacing && !stream.isPlaced) {
      return undefined
    }

    return `${this.emptying()}\x1b[?1049l${isPlacing ? `${shadow.region}${this.placing()}` : stream.sgr.replay()}`
  }

  /** What writes the other screen again as the program has it, where that can be told of every cell. */
  private repainting(): string | undefined {
    const { stream, shadow } = this
    const own = stream.hasStrange || !stream.isPlaced || !shadow.isWhole ? undefined : shadow.repaint()

    return own === undefined ? undefined : `${this.emptying()}${own}${this.placing()}`
  }

  /** Paints what changed since the last frame on the whole screen, which holds nothing else. */
  private fill(now: number): void {
    const { scene, fall } = this.showing
    if (scene === 'off' || !this.cover || now - this.cover.since >= STILL_MS) {
      return
    }
    const { columns: width, rows: height } = this.shadow
    const ms = Math.floor(now / FRAME_MS) * FRAME_MS
    const next = new Map<number, Drop>()
    const char = new Uint32Array(width * height)
    const frame = {
      width,
      height,
      buffers: { char, bg: new Uint16Array(width * height * 4) },
      setCellWithAlphaBlending: (x: number, y: number, glyph: string, ink: string, _: string, bold?: number) => {
        const at = y * width + x
        next.set(at, { glyph, ink, bg: bold ? '1;49' : '49', pen: '49', isErased: true })
        // The fall keeps off the strip as it does off words.
        char[at] = 1
      },
    }
    // A strip moves at its own pace, as it does above an agent's prompt.
    const pace = SCENES[scene].strip?.frameMs ?? FRAME_MS
    const strip = stripOf(scene, width, Math.floor(ms / pace) * pace)
    paintStrip(frame, strip.cells, strip.inks, '', { left: 0, top: height - stripRowsOf(scene), width, bold: 1 })
    const { cells, inks } = backdropOf({ scene, fall }, width, height, ms, this.options.isDark)
    paintFall(frame, cells, inks, '')
    this.draw(this.strokes(next))
    this.painted = next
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
      if (this.isUnsure || !was || was.glyph !== drop.glyph || was.ink !== drop.ink || was.bg !== drop.bg) {
        strokes.push({ at, pen: `0;${this.inkOf(drop.ink)};${drop.bg}`, text: drop.glyph })
      }
    }

    return strokes
  }

  /**
   * Everything painted, taken away. Past the end of the text, all of each row
   * and of the screen is erased at once, whatever was painted there: when the
   * window changes size, some terminals take a cell that was written and
   * erased by itself for text, and make room for it.
   */
  private erasing(): Stroke[] {
    const { columns, rows } = this.shadow
    const { tails } = this
    const strokes = [...this.painted]
      .filter(([at]) => at % columns < (tails[Math.floor(at / columns)] ?? columns))
      .map(([at, drop]) => erased(at, drop))
    // The first row keeps to itself: some terminals take all of the screen erased for a clear.
    const below = Math.max(1, tails.findLastIndex(tail => tail > 0) + 1)
    for (const [y, tail] of tails.slice(0, below).entries()) {
      if (tail < columns) {
        strokes.push({ at: y * columns + tail, pen: '0;49', text: '\x1b[K' })
      }
    }
    if (tails.length > 0 && below < rows) {
      strokes.push({ at: below * columns, pen: '0;49', text: '\x1b[J' })
    }

    return strokes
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
    if (showing.scene !== this.showing.scene) {
      // Somebody has just picked it, and is to see it around the work.
      this.quietSince = undefined
    }
    this.showing = showing
    if (showing.scene === 'off') {
      this.clear()
    }
  }

  /** How long it has to be quiet before the scene takes the whole screen; 0 for never. */
  idleAfter(ms: number): void {
    this.idleMs = ms
    if (ms === 0 && this.cover) {
      this.clear()
    }
  }

  /** A key was typed: the scene gives the whole screen back, where it had it. */
  stir(): void {
    this.quietSince = undefined
    if (this.cover) {
      this.clear()
    }
  }

  /** Whether this, which says where the cursor is, answers the program. A stage that gave up cannot tell. */
  isAnswer(report: string): boolean {
    return this.isBroken || this.shadow.isAnswer(report)
  }

  /** The window lost or gained the focus: the scene rests in the background. */
  focus(isFocused: boolean): void {
    if (isFocused !== this.isFocused) {
      this.quietSince = undefined
    }
    this.isFocused = isFocused
    if (!isFocused) {
      this.clear()
    }
  }

  /**
   * The window changed size. The terminal has already moved what was on it,
   * paint included, to places only it knows, so the paint is given up for
   * lost. A program with the whole screen redraws it, and nothing is painted
   * until it has. A shell never does that, so the main screen is written again
   * once the size has settled. A screen the scene had whole is given back
   * first, at the size it has now.
   */
  resize(columns: number, rows: number, now: number): void {
    this.painted.clear()
    if (this.held.length > 0) {
      this.pass(now)
    }
    this.quietSince = undefined
    try {
      const { shadow } = this
      const foreign = shadow.resize(columns, rows, this.mending)
      if (this.mending !== undefined || this.showing.scene !== 'off' || this.isLittered) {
        this.mending = foreign
      }
      this.sizedAt = now
      if (this.cover) {
        const { isOther } = this.cover
        const own = isOther ? `\x1b[?1049l${this.stream.sgr.replay()}` : `${shadow.repaint() ?? ''}${this.placing()}`
        this.cover.back = `${this.emptying()}${own}`
        this.clear()
      }
    } catch (error) {
      this.fail(new Uint8Array(), error)
    }
  }

  /**
   * Writes the main screen again after the window changed size, once it has
   * kept that size for a while and the terminal is free for it. To a terminal
   * the paint was text like any other: it folded it into new rows, and pushed
   * the program's away to make room. So the whole screen is written from the emulator, which never had any paint.
   * Every place is given by row and column: the terminal has nothing to be
   * asked. Rows it may hold and the emulator does not go up into the
   * scrollback first, and so are not lost.
   */
  private mend(now: number): void {
    const { shadow, stream, mending } = this
    if (this.isBroken || mending === undefined || shadow.isAlt || stream.isAlt) {
      return
    }
    if (shadow.isKnown || (this.showing.scene === 'off' && !this.isLittered)) {
      // The program has cleared it meanwhile, or there is no scene any more, nor was any of it ever moved.
      this.mending = undefined

      return
    }
    if (now < this.sizedAt + SIZED_MS || !this.isPlain || stream.hasImages || shadow.region !== '') {
      return
    }
    const [hide, show] = this.veil
    // What the emulator cannot hold, or not surely in its place, goes up with the rest.
    // So does all of it where the terminal may have grown meanwhile, and brought rows back. Its last row is then further down.
    const isAll = stream.hasStrange || this.options.isFar
    const count = isAll ? shadow.rows : mending
    const up = `\x1b[0m\x1b[r\x1b[9999;1H${'\n'.repeat(count)}`
    const own = `${shadow.repaint(false) ?? ''}${this.placing()}`
    this.painted.clear()
    this.mending = undefined
    this.options.write(`\x1b[?2026h${hide}${up}${this.emptying()}${own}${show}\x1b[?2026l`, true)
    shadow.matched(count > 0)
    this.rest(now)
  }

  /** Takes away everything painted. The terminal is then as the program alone left it. */
  clear(): void {
    if (this.cover) {
      const show = this.stream.isCursorShown ? '\x1b[?25h' : ''
      const { back } = this.cover
      this.cover = undefined
      this.quietSince = undefined
      this.painted.clear()
      this.options.write(`\x1b[?2026h${back}${show}\x1b[?2026l`, true)

      return
    }
    if (this.painted.size > 0) {
      this.draw(this.erasing())
      this.painted.clear()
    }
    if (this.isLittered) {
      // What the window moved as it changed size has to go too, settled or not.
      this.mend(this.sizedAt + SIZED_MS)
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
