import type { ReadStream, WriteStream } from 'node:tty'

/** How every program settles on dark or light; the wrapper adds what the terminal answered. */
export { isDarkBy } from '../adapters/claude-code/hooks/lib/theme.ts'

/** What a terminal said of itself before the program started. */
export type Probed = {
  /** Where the cursor stands, counted from 0. */
  at?: { row: number; column: number }
  /** Its background is a dark one. */
  isDark?: boolean
  /** Asked while it was to be on its other screen, whether it was. */
  wasThere?: boolean
  /** Whatever else came in meanwhile: keys typed ahead, which are the program's. */
  typed: Buffer
}

/** Where the window lets the desktop show through, some add how much, and call it `rgba`. */
const BACKGROUND = /\x1b\]11;rgba?:([0-9a-f]+)\/([0-9a-f]+)\/([0-9a-f]+)(?:\/[0-9a-f]+)?(?:\x07|\x1b\\)/i
const CURSOR = /\x1b\[(\d+);(\d+)R/
/** Whether the mode for the other screen is on: 1 and 3 say that it is. */
const THERE = /\x1b\[\?1049;(\d)\$y/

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
  const there = THERE.exec(text)
  if (there) {
    probed.wasThere = there[1] === '1' || there[1] === '3'
    text = text.replace(THERE, '')
  }
  const cursor = CURSOR.exec(text)
  if (cursor) {
    probed.at = { row: Number(cursor[1]) - 1, column: Number(cursor[2]) - 1 }
    text = text.replace(CURSOR, '')
  }
  probed.typed = Buffer.from(text, 'latin1')

  return probed
}

/** An answer, and the start of one with the rest still to come. Any shorter, that could be a key held with Alt. */
type Kind = { whole: RegExp; cut: RegExp }
const COLOR: Kind = { whole: BACKGROUND, cut: /\x1b\]1[\w;:/]{0,30}\x1b?$/ }
const OTHER: Kind = { whole: THERE, cut: /\x1b\[\?(?:1[\d;]{0,5}\$?)?$/ }
const PLACE: Kind = { whole: CURSOR, cut: /\x1b\[\d[\d;]{0,10}$/ }

/**
 * Takes the answers that come after the wait out of what is typed. The program
 * may ask the same things itself, and those answers are its own: a terminal
 * answers a question as often as it is asked, so the first answer to each is
 * the one still owed here, however late. Which question is answered first is
 * another matter: GNU screen says at once where its cursor is, and passes the
 * color on when the terminal around it has told.
 *
 * A terminal may also never answer the wrapper about the color, and answer the
 * program later on. `isAsked` says, once for each time the program asked, that
 * it did: it then gets the next answer, and one too many is still taken out.
 * Both say the same, so it does not matter which of the two that is.
 */
export function withoutLate(
  { at, isDark, wasThere }: Omit<Probed, 'typed'>,
  isOfOther = false,
  isAsked: () => boolean = () => false,
): (bytes: Buffer) => Buffer {
  const owed = new Set<Kind>([
    ...(at === undefined ? [PLACE] : []),
    ...(isDark === undefined ? [COLOR] : []),
    ...(isOfOther && wasThere === undefined ? [OTHER] : []),
  ])
  let cut = ''

  return bytes => {
    if (owed.size === 0) {
      return bytes
    }
    let text = cut + bytes.toString('latin1')
    cut = ''
    for (const kind of [...owed]) {
      text = text.replace(new RegExp(kind.whole, `${kind.whole.flags}g`), answer => {
        if (!owed.has(kind) || (kind === COLOR && isAsked())) {
          return answer
        }
        owed.delete(kind)

        return ''
      })
    }
    for (const kind of owed) {
      cut ||= kind.cut.exec(text)?.[0] ?? ''
    }

    return Buffer.from(text.slice(0, text.length - cut.length), 'latin1')
  }
}

/** Its background color, and where its cursor is. */
const QUESTIONS = '\x1b]11;?\x1b\\\x1b[6n'

/**
 * Asks a terminal for its background color and where its cursor is, and waits
 * up to `ms` for the answers. Every terminal answers the second question, and
 * nearly all in order, so its answer ends the wait. What comes after it is for
 * `withoutLate`.
 *
 * The terminal must be in raw mode, and nothing else may be reading it.
 */
export function probe(input: ReadStream, output: WriteStream, ms: number, question = QUESTIONS): Promise<Probed> {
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
    output.write(question)
  })
}

/** To the other screen, whether it is there, into the far corner, and back; and then where the cursor is. */
const THERE_AND_BACK = '\x1b[?2026h\x1b[?1049h\x1b[?1049$p\x1b[999;999H\x1b[?1049l\x1b[?2026l\x1b[6n'

/**
 * Tries whether the terminal has a second screen that it comes back from as it
 * was. Not all do: some keep it switched off, and then a program that goes
 * there draws over what was on the only one. The way there and back also saves
 * the cursor and restores it, so a cursor left in the corner says there is no
 * other screen. It is put back at `at`, where it was. A terminal may do that
 * much and still show no other screen, so it is also asked, and one that says
 * it was not there has none. Many do not answer that, and then the cursor has
 * to do.
 */
export async function probeOther(
  input: ReadStream,
  output: WriteStream,
  ms: number,
  at: { row: number; column: number },
): Promise<Probed & { hasOther: boolean }> {
  const probed = await probe(input, output, ms, THERE_AND_BACK)
  const isInCorner = at.row === output.rows - 1 && at.column === output.columns - 1
  const hasOther = !isInCorner && probed.wasThere !== false && probed.at?.row === at.row && probed.at.column === at.column
  if (!hasOther) {
    output.write(`\x1b[${at.row + 1};${at.column + 1}H`)
  }

  return { ...probed, hasOther }
}
