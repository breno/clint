import { Sgr } from './sgr.ts'
import { widthOf } from './width.ts'

/**
 * Follows what a program writes to its terminal, byte by byte, far enough to
 * know three things the wrapper cannot draw without: whether the terminal is
 * between sequences, whether what was just written can move what is on the
 * screen, and what the program has set that a drawing must put back.
 *
 * It never changes a byte. Where it cannot tell, it says the screen may move.
 */
export class Stream {
  private state = GROUND
  /** Bytes a character begun in UTF-8 still owes, and the character so far. */
  private owed = 0
  private point = 0
  private prefix = 0
  private parameters = ''
  private intermediates = ''
  /** The start of a string's payload, kept only as far as telling what it is takes. */
  private payload = ''
  private isLong = false

  /** Inside a synchronized-output block the program opened. */
  isSynced = false
  /** On the alternate screen. */
  isAlt = false
  /** The program went to the alternate screen, on a terminal that has none. */
  isAway = false
  /** The terminal has no alternate screen, and takes no notice of a program that goes there. */
  private readonly isOnly: boolean
  /** A hyperlink is open: whatever is printed joins it. */
  isLinked = false
  /** The program drew a picture on a screen; what it covers cannot be read from the cells. */
  private readonly images = { normal: false, alt: false }
  /** Left and right margins are on. */
  hasMargins = false
  /** The program saved or restored the cursor itself, on each screen. */
  readonly saved = { normal: false, alt: false }
  /** The program went to the alternate screen by the mode that saves the cursor on the way. */
  private isLent = false
  /** What the program set of colors and attributes. */
  sgr = new Sgr()
  private readonly kept: { normal?: Sgr; alt?: Sgr } = {}
  private readonly keptLinks: { normal?: boolean; alt?: boolean } = {}
  /** The character set each of G0 to G3 holds, and the one in use. */
  /** The four character sets, `B` for the plain one, and which is in use; `UNSURE` and nothing where terminals differ. */
  private sets = ['B', 'B', 'B', 'B']
  private shift: number | undefined = 0
  /** The next character alone comes from another set. */
  private isShiftedOnce = false
  private readonly keptSets: { normal?: [string[], number | undefined]; alt?: [string[], number | undefined] } = {}
  /** The private modes the program has on, for putting a terminal right after it died. */
  readonly modes = new Set<number>()
  /** How the program entered the alternate screen. */
  private altMode = 1049
  private keys = 0
  private isKeypad = false
  private otherKeys = false
  private moves = false

  private readonly strange = { normal: false, alt: false }
  /** How many times the program asked for the background color, less the times it was told. */
  private colorAsks = 0
  /** The cursor was sent to a place since the last character that may have left it elsewhere on some terminals. */
  isPlaced = true
  private readonly keptPlaces: { normal?: boolean; alt?: boolean } = {}
  /**
   * What the terminal holds is no longer known for sure: a sequence of colors
   * was too long to follow, or the program did what terminals take differently.
   * It went to the alternate screen, or reset the terminal, while on that
   * screen, or restored the cursor with other character sets than it saved.
   */
  isLost = false

  /**
   * Since the last character printed there were only colors, titles, and modes
   * that touch neither the screen nor the cursor. If that character filled a
   * row, its cell is still as it was printed and the wrap it left is still
   * owed. After an erase, say, terminals differ on both.
   */
  isJustPrinted = false

  constructor(isOnly = false) {
    this.isOnly = isOnly
  }

  /** The terminal is between sequences, outside any block the program holds open. */
  get isOpen(): boolean {
    return this.state === GROUND && this.owed === 0 && !this.isSynced
  }

  /**
   * The terminal's one slot for a saved cursor is in the program's use, so
   * nothing else may save there.
   */
  get holdsSlot(): boolean {
    return this.saved.normal || this.saved.alt || this.isLent
  }

  /** Text printed now would come out as plain ASCII on every terminal, not in another character set. */
  get isCharsetPlain(): boolean {
    return this.charset === 'B' && !this.isShiftedOnce
  }

  /** The character set in use. */
  private get charset(): string {
    // While it is not sure which that is, choosing one of the four settles nothing: some keep to what came back.
    return this.shift === undefined ? UNSURE : (this.sets[this.shift] ?? UNSURE)
  }

  /** The other screen is entered and left the one way that every terminal with one knows. */
  get isAltPlain(): boolean {
    return this.altMode === 1049
  }

  /** The program's cursor is showing. */
  get isCursorShown(): boolean {
    return !this.modes.has(HIDDEN)
  }

  /**
   * Whether the cursor shows is known. It is not once the program has had the
   * terminal reset itself or bring kept modes back, until it next says.
   */
  isCursorSure = true

  /** Whether the program asked for the background color and is still to hear. It counts as told after this. */
  isColorAsked(): boolean {
    const isAsked = this.colorAsks > 0
    this.colorAsks -= isAsked ? 1 : 0

    return isAsked
  }

  /** The window's focus is reported to the program. */
  get tellsFocus(): boolean {
    return this.modes.has(1004)
  }

  private get screen(): 'normal' | 'alt' {
    return this.isAlt ? 'alt' : 'normal'
  }

  /** There is a picture on the screen; the other one may have its own. */
  get hasImages(): boolean {
    return this.images[this.screen]
  }

  private set hasImages(has: boolean) {
    this.images[this.screen] = has
  }

  /**
   * Something is on the screen that cannot be written again from what an
   * emulator keeps of it: a link, an underline of another style, a character
   * terminals give different widths, a sequence not known here.
   */
  get hasStrange(): boolean {
    return this.strange[this.screen]
  }

  private set hasStrange(has: boolean) {
    this.strange[this.screen] = has
  }

  /**
   * Follows one piece of output. True where something in it can move what is
   * already on the screen other than by scrolling at a line feed or a wrap,
   * which only an emulator can tell.
   */
  scan(bytes: Uint8Array): boolean {
    this.moves = false
    for (let at = 0; at < bytes.length; at++) {
      this.step(bytes[at] ?? 0)
    }

    return this.moves
  }

  private step(byte: number): void {
    if (this.state >= OSC) {
      this.inString(byte)

      return
    }
    if (byte < 0x20) {
      this.control(byte)

      return
    }
    switch (this.state) {
      case GROUND:
        this.print(byte)
        break
      case ESCAPE:
        this.inEscape(byte)
        break
      case CSI:
        this.inCsi(byte)
        break
      case DCS_HEAD:
        this.inDcsHead(byte)
        break
    }
  }

  private print(byte: number): void {
    // The lines of the graphics set are the same everywhere. A character cut short is not.
    const isCharsetKnown = (this.charset === 'B' || this.charset === '0') && !this.isShiftedOnce
    this.isShiftedOnce = false
    // A character printed in a link, or in nobody knows which set, could not be printed again just like it.
    this.isJustPrinted = !this.isLinked && byte !== 0x7f && (isCharsetKnown || byte >= 0x80)
    const isCut = this.owed > 0 && (byte < 0x80 || byte >= 0xc0)
    if (isCut || !isCharsetKnown || byte === 0x7f || byte >= 0xf5) {
      this.strayed()
    }
    if (byte < 0x80) {
      this.owed = 0
    } else if (byte >= 0xc0) {
      this.owed = byte >= 0xf0 ? 3 : byte >= 0xe0 ? 2 : 1
      this.point = byte & (0x3f >> this.owed)
    } else if (this.owed > 0) {
      this.owed--
      this.point = (this.point << 6) | (byte & 0x3f)
      if (this.owed === 0 && (this.point < 0x80 || widthOf(this.point) === undefined)) {
        this.strayed()
      }
    } else {
      this.strayed()
    }
  }

  /** What was printed may take another width on the terminal, and leave its cursor in another column. */
  private strayed(): void {
    this.hasStrange = true
    this.isPlaced = false
  }

  /** The colors changed: what is printed in them may not be told from its cells. */
  private inked(): void {
    this.hasStrange ||= !this.sgr.isKept
  }

  /**
   * Cells are blanked in the colors now set. Terminals differ on whether a line
   * or an inverse goes with them, and where cells were told to make room for
   * the blanks, on whether the background does.
   */
  private blanked(isMoved: boolean): void {
    this.hasStrange ||= this.sgr.hasLines || (isMoved && this.sgr.hasGround)
  }

  /** The screen was emptied: what is on it from here on is what is written from here on. */
  private emptied(): void {
    this.hasStrange = !this.isPlaced || this.isLinked || !this.sgr.isKept
  }

  /** A control character: it acts wherever it falls, but for inside a string. */
  private control(byte: number): void {
    if (this.owed > 0) {
      this.strayed()
    }
    this.owed = 0
    if (byte >= 0x0a && byte <= 0x0c) {
      // It may scroll a row in.
      this.blanked(false)
    }
    // Back from the end of a full row, one terminal lands a column from another.
    this.isPlaced &&= byte !== 0x08
    // Backspace, tab and the line ends move the cursor.
    this.isJustPrinted &&= byte < 0x08 || byte > 0x0d
    switch (byte) {
      case 0x1b:
        this.state = ESCAPE
        this.intermediates = ''
        break
      case 0x18:
      case 0x1a:
        this.state = GROUND
        break
      case 0x0e:
        this.shift = 1
        break
      case 0x0f:
        this.shift = 0
        break
    }
  }

  private inEscape(byte: number): void {
    if (byte < 0x30) {
      this.intermediates += String.fromCharCode(byte)

      return
    }
    this.state = GROUND
    const final = String.fromCharCode(byte)
    // The start of a longer sequence, the end of a string, a character set.
    this.isJustPrinted &&= /^[[\]\\()]/.test(`${this.intermediates}${final}`)
    if (this.intermediates !== '') {
      this.designate(this.intermediates, final)

      return
    }
    switch (final) {
      case '[':
        this.state = CSI
        this.prefix = 0
        this.parameters = ''
        this.intermediates = ''
        this.isLong = false
        break
      case ']':
        this.open(OSC)
        break
      case 'P':
        this.state = DCS_HEAD
        this.parameters = ''
        break
      case '_':
        this.open(APC)
        break
      case '^':
      case 'X':
        this.open(TEXT)
        break
      case '7':
        this.save()
        break
      case '8':
        this.restore()
        break
      case 'c':
        this.reset()
        break
      case '=':
        this.isKeypad = true
        break
      case '>':
        this.isKeypad = false
        break
      case 'n':
        this.shift = 2
        break
      case 'o':
        this.shift = 3
        break
      // Index and next line scroll only at the foot of the region, which the emulator sees.
      case 'D':
      case 'E':
        this.blanked(false)
        break
      case 'M':
        this.moves = true
        this.blanked(true)
        break
      case 'H':
      case 'Z':
      case '\\':
      case '|':
      case '}':
      case '~':
        break
      // One character from another set.
      case 'N':
      case 'O':
        this.isShiftedOnce = true
        this.hasStrange = true
        break
      default:
        this.moves = true
        this.hasStrange = true
    }
  }

  /** `ESC ( B` and its kin choose a character set; the rest with a byte between are rare. */
  private designate(intermediates: string, final: string): void {
    const slot = intermediates.length === 1 ? '()*+'.indexOf(intermediates) : -1
    const wide = intermediates.length === 1 ? '-./'.indexOf(intermediates) : -1
    if (slot >= 0) {
      this.sets[slot] = final
    } else if (wide >= 0) {
      this.sets[wide + 1] = `96${final}`
    } else if (intermediates !== ' ' && intermediates !== '%') {
      // Among them the sets with a longer name, which some terminals do not know.
      const longer = '()*+'.indexOf(intermediates.charAt(0))
      if (longer >= 0) {
        this.sets[longer] = UNSURE
      }
      this.moves = true
      this.hasStrange = true
    } else if (intermediates === '%') {
      // To some, choosing UTF-8 or not also sets the first of the four, and goes back to it.
      this.unsettle(['B', ...this.sets.slice(1)], 0)
      if (final !== 'G') {
        this.strayed()
      }
    }
  }

  /** On some terminals the character sets are now these, and on some they are as they were: only what is the same is sure. */
  private unsettle(sets: string[], shift: number | undefined): void {
    this.sets = this.sets.map((set, at) => (set === sets[at] ? set : UNSURE))
    this.shift = this.shift === shift ? shift : undefined
  }

  private inCsi(byte: number): void {
    if (byte >= 0x40) {
      this.state = GROUND
      if (byte < 0x7f) {
        this.csi(String.fromCharCode(byte))
      }

      return
    }
    if (this.parameters.length + this.intermediates.length >= LONGEST) {
      this.isLong = true

      return
    }
    const isFirst = this.parameters === '' && this.intermediates === '' && this.prefix === 0
    if (byte >= 0x3c && isFirst) {
      this.prefix = byte
    } else if (byte >= 0x30) {
      this.parameters += String.fromCharCode(byte)
    } else {
      this.intermediates += String.fromCharCode(byte)
    }
  }

  private csi(final: string): void {
    // Which modes, `mode` says.
    this.isJustPrinted &&= final === 'm' || (this.prefix === 0x3f && 'hl'.includes(final))
    if (this.isLong) {
      this.moves = true
      this.hasStrange = true
      this.isLost ||= final === 'm'

      return
    }
    const first = Number(this.parameters.split(/[;:]/)[0] || 0)
    if (this.intermediates !== '') {
      this.csiWithIntermediates(`${this.intermediates}${final}`)
    } else if (this.prefix === 0x3f) {
      this.csiPrivate(final)
    } else if (this.prefix !== 0) {
      this.csiKeys(final, first)
    } else if (final === 'm') {
      this.sgr.apply(this.parameters)
      this.inked()
    } else if (final === 'J') {
      // Some terminals push the screen into the scrollback as they clear it.
      this.moves = true
      if (first >= 2) {
        this.hasImages = false
      }
      if (first === 2) {
        this.emptied()
      }
      this.blanked(false)
    } else if (final === 'h' || final === 'l') {
      // Insert mode: what is printed pushes the rest of its row along.
      this.moves ||= this.parameters.split(';').includes('4')
    } else if (final === 's') {
      this.save()
      // To some terminals this sets margins, and sends the cursor home.
      this.isPlaced = false
    } else if (final === 'u') {
      this.restore()
    } else if (final === 't') {
      this.moves ||= !REPORTS.has(first)
      this.hasStrange ||= !REPORTS.has(first)
    } else if (!STILL.includes(final)) {
      this.moves = true
      this.hasStrange ||= !MOVING.includes(final)
      // Where that leaves the cursor in its row differs.
      this.isPlaced &&= final !== 'L' && final !== 'M'
      this.blanked(final !== 'b')
    } else if (final === 'K' || final === 'X') {
      this.blanked(false)
    } else if (final === 'H' || final === 'f') {
      this.isPlaced = true
    } else if (final === 'i') {
      // Some terminals can send what follows to a printer, and not to the screen.
      this.hasStrange = true
    }
  }

  private csiPrivate(final: string): void {
    if (final === 'h' || final === 'l') {
      for (const word of this.parameters.split(';')) {
        this.mode(Number(word), final === 'h')
      }
    } else if (!'KnuSmsc'.includes(final)) {
      // Among them the selective erase of the screen, and modes the terminal kept and brings back.
      this.moves = true
      this.hasStrange = true
      this.isCursorSure &&= final !== 'r'
    }
  }

  private mode(mode: number, isOn: boolean): void {
    this.isJustPrinted &&= mode === 25 || mode === 2026 || RESTORED.has(mode)
    switch (mode) {
      case 2026:
        this.isSynced = isOn
        break
      case 47:
      case 1047:
      case 1049:
        if (this.isOnly) {
          this.isAway = isOn
          break
        }
        this.moves = true
        this.isLost ||= mode === 1049 && isOn && this.isAlt
        this.isAlt = isOn
        this.altMode = mode
        if (mode === 1049 && isOn) {
          // It saves the cursor as it leaves the main screen, and finds the other one empty.
          this.isLent = true
          this.keep('normal')
          this.emptied()
          this.hasImages = false
        } else if (mode === 1049) {
          // And restores it on the way back. Not every terminal brings the colors back with it.
          const was = this.sgr.replay()
          this.recall('normal')
          if (this.sgr.replay() !== was) {
            this.sgr.isSure = false
          }
          // Restoring with nothing lent says the program counts on what the slot holds.
          this.saved.normal ||= !this.isLent
          this.isLent = false
        }
        // By the older two, terminals differ on what is there.
        this.hasStrange ||= isOn && mode !== 1049
        break
      case 1048:
        if (isOn) {
          this.save()
        } else {
          this.restore()
        }
        break
      case 3:
        this.moves = true
        this.hasStrange = true
        break
      case 45:
        // A backspace may go to the row above, on the terminals that have it.
        this.set(mode, isOn)
        this.strayed()
        break
      case 25:
        this.set(HIDDEN, !isOn)
        this.isCursorSure = true
        break
      case 69:
        this.hasMargins = isOn
        this.strayed()
        break
      default:
        this.set(mode, isOn)
    }
  }

  private set(mode: number, isOn: boolean): void {
    if (isOn) {
      this.modes.add(mode)
    } else {
      this.modes.delete(mode)
    }
  }

  /** The sequences that begin `>`, `<` or `=`: how keys are reported, and who the terminal is. */
  private csiKeys(final: string, first: number): void {
    const prefix = String.fromCharCode(this.prefix)
    if (final === 'u') {
      if (prefix === '>') {
        this.keys++
      } else if (prefix === '<') {
        this.keys = Math.max(0, this.keys - Math.max(1, first))
      }
    } else if (prefix === '>' && final === 'm') {
      this.otherKeys = /^4;[1-9]/.test(this.parameters)
    } else if (!'cqntTpsf'.includes(final)) {
      this.moves = true
      this.hasStrange = true
    }
  }

  private csiWithIntermediates(tail: string): void {
    switch (tail) {
      case '!p':
        // A soft reset: the screen stays, what was set goes.
        this.sgr.reset()
        this.sets = ['B', 'B', 'B', 'B']
        this.shift = 0
        this.hasMargins = false
        // Most terminals show the cursor again here, and after a full reset; not all.
        this.modes.delete(HIDDEN)
        this.isCursorSure = false
        break
      case '#p':
      case '#q':
      case '#{':
      case '#}':
        // A stack of colors and attributes, kept in the terminal.
        this.sgr.isSure = false
        this.inked()
        break
      case ' q':
      case ' t':
      case ' u':
      case '$p':
      case '#P':
      case '#Q':
      case '#R':
        break
      case '"q':
        // Characters that some ways of erasing leave alone.
        this.hasStrange = true
        break
      default:
        this.moves = true
        // Vim sends `0%m`, and no terminal has a meaning for it.
        this.hasStrange ||= tail !== '%m'
    }
  }

  private inDcsHead(byte: number): void {
    if (byte < 0x40) {
      if (this.parameters.length < LONGEST) {
        this.parameters += String.fromCharCode(byte)
      }

      return
    }
    const head = `${this.parameters}${String.fromCharCode(byte)}`
    if (head === '=1s') {
      // The older spelling of a synchronized block.
      this.isSynced = true
    } else if (head === '=2s') {
      this.isSynced = false
    } else if (/^[0-9;]*q$/.test(head)) {
      this.hasImages = true
      this.moves = true
      this.hasStrange = true
    } else if (!/^[$+][qp]$/.test(head)) {
      this.moves = true
      // `z` means nothing: Vim sends one to see whether the terminal takes such strings in at all.
      this.hasStrange ||= head !== 'z'
    }
    this.open(TEXT)
  }

  private open(state: number): void {
    this.state = state
    this.payload = ''
  }

  private inString(byte: number): void {
    const ends = byte === 0x1b || byte === 0x18 || byte === 0x1a
    if (ends || (this.state === OSC && byte === 0x07)) {
      this.close()
      this.state = GROUND
      if (byte === 0x1b) {
        this.control(byte)
      }

      return
    }
    if (this.payload.length < LONGEST) {
      this.payload += String.fromCharCode(byte)
    }
  }

  /** A string ended: what it was, as far as its first bytes say. */
  private close(): void {
    if (this.state === APC) {
      if (this.payload.startsWith('G')) {
        this.hasImages = true
        this.moves = true
        this.hasStrange = true
      }
    } else if (this.state === OSC) {
      const link = /^8;[^;]*;(.?)/.exec(this.payload)
      if (link) {
        this.isLinked = link[1] !== ''
        this.hasStrange ||= this.isLinked
      } else if (/^1337;(File|MultipartFile|FilePart)/.test(this.payload)) {
        this.hasImages = true
        this.moves = true
        this.hasStrange = true
      } else if (/^(66|133);/.test(this.payload)) {
        // Text of another size, and marks on the rows of a prompt.
        this.strayed()
      } else if (/^(11|10;[^;]*);\?/.test(this.payload)) {
        // Asked for by itself, or in one with the color of the text.
        this.colorAsks++
      }
    }
  }

  private save(): void {
    this.saved[this.screen] = true
    this.keep(this.screen)
  }

  /** What a terminal saves with the cursor on a screen: the colors, the character sets, a link. */
  private keep(screen: 'normal' | 'alt'): void {
    this.kept[screen] = this.sgr.copy()
    this.keptSets[screen] = [[...this.sets], this.shift]
    this.keptLinks[screen] = this.isLinked
    this.keptPlaces[screen] = this.isPlaced
  }

  private restore(): void {
    this.saved[this.screen] = true
    this.recall(this.screen)
  }

  /** The colors come back as they were when the cursor was saved on a screen, and on some terminals the character sets. */
  private recall(screen: 'normal' | 'alt'): void {
    const was = this.sgr
    this.sgr = this.kept[screen]?.copy() ?? new Sgr()
    // Terminals differ on whether an underline's style and color are saved with the rest,
    // and on whether a link is: one open then or now may be open after, and is taken to be.
    const isLinked = this.isLinked || (this.keptLinks[screen] ?? false)
    this.sgr.isSure &&= was.isSure && !was.hasUnderline && !this.sgr.hasUnderline && !isLinked
    this.isLinked = isLinked
    const [sets, shift] = this.keptSets[screen] ?? [['B', 'B', 'B', 'B'], 0]
    this.isLost ||= this.shift !== shift || this.sets.some((set, at) => set !== sets[at])
    this.unsettle(sets, shift)
    this.isPlaced = this.keptPlaces[screen] ?? false
    this.hasStrange ||= isLinked || !this.sgr.isKept
  }

  /** A full reset: the terminal as it began. */
  private reset(): void {
    const wasAlt = this.isAlt
    this.moves = true
    this.isSynced = false
    this.isAlt = false
    this.isAway = false
    this.isLinked = false
    this.images.normal = false
    this.images.alt = false
    this.strange.normal = false
    this.strange.alt = false
    this.hasMargins = false
    this.saved.normal = false
    this.saved.alt = false
    this.isLent = false
    this.kept.normal = undefined
    this.kept.alt = undefined
    this.keptSets.normal = undefined
    this.keptSets.alt = undefined
    this.keptLinks.normal = undefined
    this.keptLinks.alt = undefined
    this.keptPlaces.normal = undefined
    this.keptPlaces.alt = undefined
    this.isPlaced = true
    this.isLost ||= wasAlt
    this.sgr = new Sgr()
    this.sets = ['B', 'B', 'B', 'B']
    this.shift = 0
    this.modes.clear()
    this.isCursorSure = false
    this.keys = 0
    this.isKeypad = false
    this.otherKeys = false
  }

  /**
   * What undoes the modes the program left on, for a terminal whose program
   * died before it could: its screen, its mouse and key reports, its cursor.
   */
  leftovers(): string {
    let undo = ''
    if (this.state !== GROUND) {
      // Ends a sequence left half written.
      undo += '\x18'
    }
    if (this.isSynced) {
      undo += '\x1b[?2026l'
    }
    for (const mode of this.modes) {
      if (RESTORED.has(mode)) {
        undo += `\x1b[?${mode}l`
      }
    }
    if (this.keys > 0) {
      undo += `\x1b[<${this.keys}u`
    }
    if (this.otherKeys) {
      undo += '\x1b[>4m'
    }
    if (this.isKeypad) {
      undo += '\x1b>'
    }
    if (this.isLinked) {
      undo += '\x1b]8;;\x1b\\'
    }
    undo += '\x1b[0m'
    if (!this.isCharsetPlain) {
      undo += '\x1b(B\x0f'
    }
    if (this.isAlt) {
      undo += `\x1b[?${this.altMode}l`
    }
    if (!this.isCursorShown) {
      undo += '\x1b[?25h'
    }

    return undo
  }
}

const GROUND = 0
const ESCAPE = 1
const CSI = 2
const DCS_HEAD = 3
/** The states at and past this one are strings, read until their terminator. */
const OSC = 4
const APC = 5
const TEXT = 6

/** A character set that is one thing on some terminals and another on others. */
const UNSURE = '?'
/** As much of a sequence's parameters, or of a string's start, as is kept. */
const LONGEST = 64

/** How a hidden cursor is kept among the modes: showing is the default, so hiding is what is on. */
const HIDDEN = -25

/**
 * The plain sequences that leave every cell where it is: the cursor's moves,
 * erasing within a line, tab stops, the scroll region, reports.
 */
const STILL = 'ABCDEFGHIKXZ`adefgcinqrx'

/** Those that do move what is there, and that every emulator knows. */
const MOVING = '@LMPSTb'

/** The window sequences that only report, or name the window. */
const REPORTS = new Set([11, 13, 14, 15, 16, 18, 19, 20, 21, 22, 23])

/** The modes worth turning off behind a program that died: keys, mouse, focus, paste. */
const RESTORED = new Set([1, 9, 1000, 1001, 1002, 1003, 1004, 1005, 1006, 1015, 1016, 2004])
