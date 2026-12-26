/** What comes within this of the key that woke it, or of more like it, is part of it: a paste, a turn of the wheel. */
const BURST_MS = 50

/** What a terminal says by itself, which nobody typed: the focus, a change of its colors or its size, an answer. */
const REPORTS = /\x1b\[(?:[IO]|\?[\d;$]*[a-zA-Z]|48;[\d:;]+t)|\x1b[\]P_][^\x07\x1b]*(?:\x07|\x1b\\)/g
/** A key or a button let go, and the mouse on its way there with the button down. */
const RELEASES = /^(?:\x1b\[<(?:3[2-4];\d+;\d+M|\d+;\d+;\d+m)|\x1b\[M#[^]{2}|\x1b\[[\d:;]*;\d*:3(?:;[\d:]*)?[u~A-Z])+/
const [PASTE, PASTED] = ['\x1b[200~', '\x1b[201~']

/**
 * Keeps the key that gives the screen back from the program, which was not
 * what it was typed to: whoever typed it could not see the work. All that
 * belongs to it stays back too, or half a paste would be typed into the
 * program, and a button let go that was never pressed there.
 */
export class Wake {
  /** When the last of what was kept back came; nothing while all goes through. */
  private keptAt: number | undefined
  private isPasting = false
  /** The end of what was kept back: the mark that ends a paste may come in two pieces. */
  private tail = ''

  /** What of this input goes to the program. `stir` is told of a key, and says whether it gave the screen back. */
  sift(bytes: Buffer, now: number, stir: () => boolean): Buffer {
    // One character per byte, so that what goes on goes as it came.
    const text = bytes.toString('latin1')
    const keys = text.replace(REPORTS, '')
    if (keys === '') {
      return bytes
    }
    if (!stir()) {
      if (this.keptAt === undefined) {
        return bytes
      }
      if (!this.isPasting && now - this.keptAt >= BURST_MS) {
        const rest = text.replace(RELEASES, '')
        this.keptAt = rest === '' ? this.keptAt : undefined

        return Buffer.from(rest, 'latin1')
      }
    }
    this.keptAt = now
    const kept = this.tail + keys
    const [start, end] = [kept.lastIndexOf(PASTE), kept.lastIndexOf(PASTED)]
    this.isPasting = start === end ? this.isPasting : start > end
    this.tail = kept.slice(1 - PASTED.length)

    return Buffer.from((text.match(REPORTS) ?? []).join(''), 'latin1')
  }
}
