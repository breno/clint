/**
 * How long nothing may have been typed before a key is the program's again.
 * Longer than a key held down takes to repeat, and than a second tap.
 */
export const QUIET_MS = 1000

/** Where the cursor is. A key looks the same: F3, with Shift or Ctrl held. */
const PLACE = /^\x1b\[\d+;\d+R$/
/** What a terminal says by itself, which nobody typed: the focus, a change of its colors or its size, an answer. */
const REPORTS =
  /\x1b\[(?:[IO]|[?>=][\d;$]*[a-zA-Z]|\d+n|[\d;:]+t|[\d;]+\$y|\d+;\d+R)|\x1b[\]P_][^\x07\x1b]*(?:\x07|\x1b\\)/g
/** A key or a button let go, and the mouse on its way there with the button down. */
const RELEASES = /^(?:\x1b\[<(?:3[2-4];\d+;\d+M|\d+;\d+;\d+m)|\x1b\[M#[^]{2}|\x1b\[[\d:;]*;\d*:3(?:;[\d:]*)?[u~A-Z])+/
/** A sequence with its end still to come. */
const CUT = /\x1b(?:\[[<-?]?[ -;]*|[\]P_][^\x07\x1b]*\x1b?)?$/
const [PASTE, PASTED] = ['\x1b[200~', '\x1b[201~']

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
  private readonly stir: () => void
  private readonly isAnswer: () => boolean

  /** `stir` is told of a key, and `isAnswer` says whether the program is waiting to hear where the cursor is. */
  constructor(stir: () => void, isAnswer: () => boolean) {
    this.stir = stir
    this.isAnswer = isAnswer
  }

  /** The scene had the whole screen, and gave it back just now, for whatever reason. */
  hold(now: number): void {
    this.keptAt = now
    this.isPasting = false
    this.cut = ''
  }

  /** What of this input goes to the program. */
  sift(bytes: Buffer, now: number): Buffer {
    if (!this.isHolding(now)) {
      this.cut = ''
    }
    const { cut } = this
    // One character per byte, so that what goes on goes as it came.
    const text = cut + bytes.toString('latin1')
    let reports = ''
    const keys = text.replace(REPORTS, report => {
      if (PLACE.test(report) && !this.isAnswer()) {
        return report
      }
      reports += report

      return ''
    })
    if (keys === '' || keys === cut) {
      this.cut = keys

      return Buffer.from(reports, 'latin1')
    }
    // Where the scene has the screen it is given back here, and `hold` is called.
    this.stir()
    if (this.keptAt === undefined) {
      return bytes
    }
    if (!this.isHolding(now)) {
      const rest = text.replace(RELEASES, '')
      this.keptAt = rest === '' ? this.keptAt : undefined

      return Buffer.from(rest, 'latin1')
    }
    this.keptAt = now
    const [start, end] = [keys.lastIndexOf(PASTE), keys.lastIndexOf(PASTED)]
    this.isPasting = start === end ? this.isPasting : start > end
    this.cut = CUT.exec(keys)?.[0] ?? ''

    return Buffer.from(reports, 'latin1')
  }

  private isHolding(now: number): boolean {
    return this.keptAt !== undefined && (this.isPasting || now - this.keptAt < QUIET_MS)
  }
}
