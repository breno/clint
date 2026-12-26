import type { ReadStream, WriteStream } from 'node:tty'

/** What a terminal said of itself before the program started. */
export type Probed = {
  /** Where the cursor stands, counted from 0. */
  at?: { row: number; column: number }
  /** Its background is a dark one. */
  isDark?: boolean
  /** Whatever else came in meanwhile: keys typed ahead, which are the program's. */
  typed: Buffer
}

const BACKGROUND = /\x1b\]11;rgb:([0-9a-f]+)\/([0-9a-f]+)\/([0-9a-f]+)(?:\x07|\x1b\\)/i
const CURSOR = /\x1b\[(\d+);(\d+)R/

/** Reads the answers out of what a terminal sent back; the rest is what was typed. */
export function answersIn(received: Buffer): Probed {
  // One character per byte, so that what is left goes back to bytes as it came.
  let text = received.toString('latin1')
  const probed: Probed = { typed: Buffer.alloc(0) }
  const background = BACKGROUND.exec(text)
  if (background) {
    const [red, green, blue] = background.slice(1).map(hex => parseInt(hex, 16) / (16 ** hex.length - 1))
    probed.isDark = 0.2126 * (red ?? 0) + 0.7152 * (green ?? 0) + 0.0722 * (blue ?? 0) < 0.5
    text = text.replace(BACKGROUND, '')
  }
  const cursor = CURSOR.exec(text)
  if (cursor) {
    probed.at = { row: Number(cursor[1]) - 1, column: Number(cursor[2]) - 1 }
    text = text.replace(CURSOR, '')
  }
  probed.typed = Buffer.from(text, 'latin1')

  return probed
}

/** The start of an answer, with the rest still to come. Any shorter, it could be a key held with Alt. */
const CUT = /\x1b(?:\]1[\w;:/]{0,30}\x1b?|\[\d[\d;]{0,10})$/

/**
 * Takes the answers that come after the wait out of what is typed. The program
 * may ask the same things itself, and those answers are its own: a terminal
 * answers in order, so the first of each is the one still owed here. Once the
 * cursor's has come nothing more is, and all goes through as it came.
 */
export function withoutLate({ at, isDark }: Probed): (bytes: Buffer) => Buffer {
  let owesCursor = at === undefined
  let owesColor = owesCursor && isDark === undefined
  let cut = ''

  return bytes => {
    if (!owesCursor) {
      return bytes
    }
    let text = cut + bytes.toString('latin1')
    cut = ''
    const cursor = CURSOR.exec(text)
    const color = owesColor ? BACKGROUND.exec(text) : null
    if (cursor) {
      owesCursor = false
      text = text.replace(CURSOR, '')
    }
    if (color && (!cursor || color.index < cursor.index)) {
      owesColor = false
      text = text.replace(BACKGROUND, '')
    }
    if (owesCursor) {
      cut = CUT.exec(text)?.[0] ?? ''
      text = text.slice(0, text.length - cut.length)
    }

    return Buffer.from(text, 'latin1')
  }
}

/**
 * Asks a terminal for its background color and where its cursor is, and waits
 * up to `ms` for the answers. Every terminal answers the second question, and
 * in order, so its answer also says the first has been answered or never will.
 *
 * The terminal must be in raw mode, and nothing else may be reading it.
 */
export function probe(input: ReadStream, output: WriteStream, ms: number): Promise<Probed> {
  return new Promise(resolve => {
    let received = Buffer.alloc(0)
    const done = () => {
      clearTimeout(timer)
      input.off('data', heard)
      input.pause()
      resolve(answersIn(received))
    }
    const heard = (chunk: Buffer) => {
      received = Buffer.concat([received, chunk])
      if (CURSOR.test(received.toString('latin1'))) {
        done()
      }
    }
    const timer = setTimeout(done, ms)
    input.on('data', heard)
    input.resume()
    output.write('\x1b]11;?\x1b\\\x1b[6n')
  })
}

/** Dark or light, from what the environment says where the terminal did not. */
export function isDarkBy(env: NodeJS.ProcessEnv, probed: boolean | undefined): boolean {
  if (env.CLINT_THEME === 'light' || env.CLINT_THEME === 'dark') {
    return env.CLINT_THEME === 'dark'
  }
  if (probed !== undefined) {
    return probed
  }
  // Set by some terminals as `foreground;background`, each one of the sixteen colors.
  const background = Number(env.COLORFGBG?.split(';').pop() ?? Number.NaN)

  return !(background === 7 || (background >= 9 && background <= 15))
}
