/**
 * How long nothing may have been typed before a key is the program's again.
 * Longer than a key held down takes to repeat, and than a second tap.
 */
export const QUIET_MS = 1000

/**
 * How long a paste may be silent, its last mark still to come, before it counts
 * as over: were that mark lost, no key would ever go through again.
 */
export const STALL_MS = 3000

/** Where the cursor is. A key looks the same: F3, with Shift or Ctrl held. */
const PLACE = /^\x1b\[\d+;\d+R$/
/**
 * What a terminal says by itself, which nobody typed: the focus, a change of
 * its colors or its size, an answer. No answer has an Enter or the like in it,
 * and each begins in a way of its own.
 */
const REPORTS =
  /\x1b\[(?:[IO]|[?>=][\d;$]*[a-zA-Z]|\d+n|[\d;:]+t|[\d;]+\$y|\d+;\d+R)|\x1b(?:\][\dlL]|P[\d>!$+@]|_G)[^\x00-\x1f\x7f]*(?:\x07|\x1b\\)/g
/** A key or a button let go, and the mouse on its way there with the button down. */
const RELEASES = /^(?:\x1b\[<(?:3[2-4];\d+;\d+M|\d+;\d+;\d+m)|\x1b\[M#[^]{2}|\x1b\[[\d:;]*;\d*:3(?:;[\d:]*)?[u~A-Z])+/
/** A sequence with its end still to come. */
const CUT = /\x1b(?:\[[<-?]?[ -;]*|[\]P_][^\x00-\x1f\x7f]*\x1b?)?$/
/** So much of one no single key sends: Escape is one byte, and with Alt a bracket is two. */
const MORE_THAN_A_KEY = 3
const [PASTE, PASTED] = ['\x1b[200~', '\x1b[201~']

/** What this asks of the wrapper. */
type Asks = {
  /** The scene has the whole screen. */
  isCovered: () => boolean
  /** A key was typed. */
  stir: () => void
  /** Whether this, which says where the cursor is, answers the program, and is not the key that looks the same. */
  isAnswer: (report: string) => boolean
}

/**
 * Keeps what is typed as the screen is given back from the program. Whoever
 * typed it could not see the work, and the program may be waiting for a yes or
 * a no. So nothing typed, pasted or clicked goes through until the keyboard
 * has been still for a while. What the terminal says by itself always does.
 */
export class Wake {
  /** When the screen was given back, or the last was kept back after it; nothing while all goes through. */
  private keptAt: number | undefined
  private isPasting = false
  /** The end of what was kept back, where it is the start of a sequence: a slow line brings one in pieces. */
  private cut = ''
  /** What was cut has come a byte at a time since, as keys do and answers do not. */
  private isByKey = false
  /** What was cut may be typed or not: its end will tell. */
  private isOpen = false
  private readonly asks: Asks

  constructor(asks: Asks) {
    this.asks = asks
  }

  /** The scene had the whole screen, and gave it back just now, for whatever reason. */
  hold(now: number): void {
    this.keptAt = now
    this.isPasting = false
  }

  /** What of this input goes to the program. */
  sift(bytes: Buffer, now: number): Buffer {
    // One character per byte, so that what goes on goes as it came.
    const piece = bytes.toString('latin1')
    const isQuiet = !this.isPasting && (this.keptAt === undefined || now - this.keptAt >= QUIET_MS)
    if (isQuiet && !this.isOpen && !this.asks.isCovered()) {
      return Buffer.from(this.pass(piece), 'latin1')
    }
    if (this.isPasting && now - (this.keptAt ?? now) >= STALL_MS) {
      // What comes now is kept all the same, and has to be followed by quiet: it may be the rest of the paste.
      this.isPasting = false
    }
    const { cut } = this
    const [keys, reports] = this.sorted(cut + piece, cut.length)
    if (keys !== cut || cut === '') {
      this.cut = CUT.exec(keys)?.[0] ?? ''
      this.isByKey = this.cut.length > piece.length && (this.isByKey || piece.length === 1)
      this.isOpen = !this.isPasting && this.cut === keys && keys.length >= MORE_THAN_A_KEY && !this.isByKey
      if (keys !== '' && !this.isOpen) {
        this.keep(keys, now)
      }
    }

    return Buffer.from(reports, 'latin1')
  }

  /** With nothing to keep back, all goes through, but for the end of a press that did not. */
  private pass(piece: string): string {
    this.cut = ''
    if (this.sorted(piece, 0)[0] !== '') {
      this.asks.stir()
    }
    if (this.keptAt === undefined) {
      return piece
    }
    const rest = piece.replace(RELEASES, '')
    this.keptAt = rest === '' ? this.keptAt : undefined

    return rest
  }

  private keep(keys: string, now: number): void {
    // Where the scene has the screen it is given back here, and `hold` is called.
    this.asks.stir()
    this.keptAt = now
    const [start, end] = [keys.lastIndexOf(PASTE), keys.lastIndexOf(PASTED)]
    this.isPasting = start === end ? this.isPasting : start > end
  }

  /** What was typed of a text, and what the terminal said by itself. The first `before` characters came earlier. */
  private sorted(text: string, before: number): [keys: string, reports: string] {
    let reports = ''
    const keys = text.replace(REPORTS, (report: string, at: number) => {
      if ((at < before && this.isByKey) || (PLACE.test(report) && !this.asks.isAnswer(report))) {
        return report
      }
      reports += report

      return ''
    })

    return [keys, reports]
  }
}
