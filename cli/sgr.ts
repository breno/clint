/**
 * The colors and attributes a program has set, followed from its own SGR
 * sequences, so they can be set again after something else has been drawn.
 * Each trait keeps the words that last set it; a word that clears a trait
 * drops them.
 */
export class Sgr {
  private readonly traits = new Map<string, string>()
  /** False once a word was seen that this does not know how to keep. */
  isSure = true

  /** Follows one sequence, given its parameters as written: `1;38;5;9`. */
  apply(parameters: string): void {
    const words = parameters.split(';')
    for (let at = 0; at < words.length; at++) {
      const word = words[at] ?? ''
      if (word.includes(':')) {
        this.sub(word)
        continue
      }
      const code = word === '' ? 0 : Number(word)
      if (code === 38 || code === 48 || code === 58) {
        // A color spelled over the next words: `5;n`, or `2;r;g;b`.
        const size = words[at + 1] === '5' ? 2 : words[at + 1] === '2' ? 4 : 0
        if (size === 0) {
          this.isSure = false
          continue
        }
        this.traits.set(COLORS[code] ?? '', words.slice(at, at + size + 1).join(';'))
        at += size
        continue
      }
      this.plain(code)
    }
  }

  /** One word with its parts joined by colons: `4:3`, `38:2::10:20:30`. */
  private sub(word: string): void {
    const code = Number(word.slice(0, word.indexOf(':')))
    if (code === 38 || code === 48 || code === 58) {
      this.traits.set(COLORS[code] ?? '', word)
    } else if (code === 4) {
      if (/^4:0*$/.test(word)) {
        this.traits.delete('underline')
      } else {
        this.traits.set('underline', word)
      }
    } else {
      this.isSure = false
    }
  }

  private plain(code: number): void {
    if (code === 0) {
      this.traits.clear()
      this.isSure = true

      return
    }
    const cleared = CLEARS[code]
    if (cleared) {
      for (const trait of cleared) {
        this.traits.delete(trait)
      }

      return
    }
    const trait = traitOf(code)
    if (trait) {
      this.traits.set(trait, String(code))
    } else {
      // Unknown here: whether a terminal keeps it, and what clears it, is anyone's guess.
      this.isSure = false
    }
  }

  /**
   * An underline is set, or a color for one. Not every terminal brings its
   * style and color back when it restores a saved cursor.
   */
  get hasUnderline(): boolean {
    return this.traits.has('underline') || this.traits.has('line')
  }

  /** Something is set that would show on a blank: a line, or the colors inverted. */
  get hasLines(): boolean {
    return LINES.some(trait => this.traits.has(trait))
  }

  /** A background is set. */
  get hasGround(): boolean {
    return this.traits.has('bg')
  }

  /** All that is set is something an emulator keeps with a cell, so what is printed in it can be printed again. */
  get isKept(): boolean {
    return this.isSure && [...this.traits].every(([trait, words]) => KEPT[trait]?.test(words) ?? false)
  }

  /** Back to nothing set. */
  reset(): void {
    this.traits.clear()
    this.isSure = true
  }

  /** What leaves a terminal with exactly what is set here. */
  replay(): string {
    return settingOf(['0', ...this.traits.values()])
  }

  copy(): Sgr {
    const twin = new Sgr()
    for (const [trait, words] of this.traits) {
      twin.traits.set(trait, words)
    }
    twin.isSure = this.isSure

    return twin
  }
}

/** The most numbers in one sequence: some terminals drop the rest, and one falls over. */
const MOST = 16

/** What sets all these, each one or more words that stay together: one sequence, or more where they do not fit in it. */
export function settingOf(parts: string[]): string {
  let text = ''
  let room = 0
  for (const words of parts) {
    const size = words.split(/[;:]/).length
    const isFull = size > room
    text += `${isFull ? `${text && 'm'}\x1b[` : ';'}${words}`
    room = (isFull ? MOST : room) - size
  }

  return `${text}m`
}

const LINES = ['underline', 'inverse', 'strike', 'overline', 'frame']
const COLOR = /^(?:\d+|[34]8;5;\d+|[34]8;2;\d+;\d+;\d+|[34]8:5:\d+|[34]8:2::\d+:\d+:\d+)$/
/** The traits an emulator keeps with a cell, and the words of each that it keeps as they were. */
const KEPT: Record<string, RegExp> = {
  fg: COLOR,
  bg: COLOR,
  bold: /./,
  dim: /./,
  italic: /./,
  underline: /^4(?::1)?$/,
  blink: /^5$/,
  inverse: /./,
  hidden: /./,
  strike: /./,
  overline: /./,
}

const COLORS: Record<number, string> = { 38: 'fg', 48: 'bg', 58: 'line' }

/** The trait a plain word sets, if it is one this knows. */
function traitOf(code: number): string | undefined {
  if (SETS[code]) {
    return SETS[code]
  }
  if ((code >= 30 && code <= 37) || (code >= 90 && code <= 97)) {
    return 'fg'
  }
  if ((code >= 40 && code <= 47) || (code >= 100 && code <= 107)) {
    return 'bg'
  }

  return code >= 11 && code <= 19 ? 'font' : undefined
}

/** The trait each plain word sets. */
const SETS: Record<number, string> = {
  1: 'bold',
  2: 'dim',
  3: 'italic',
  4: 'underline',
  5: 'blink',
  6: 'blink',
  7: 'inverse',
  8: 'hidden',
  9: 'strike',
  20: 'fraktur',
  21: 'underline',
  51: 'frame',
  52: 'frame',
  53: 'overline',
  73: 'script',
  74: 'script',
}

/** The traits each plain word clears. */
const CLEARS: Record<number, readonly string[]> = {
  10: ['font'],
  22: ['bold', 'dim'],
  23: ['italic', 'fraktur'],
  24: ['underline'],
  25: ['blink'],
  27: ['inverse'],
  28: ['hidden'],
  29: ['strike'],
  39: ['fg'],
  49: ['bg'],
  54: ['frame'],
  55: ['overline'],
  59: ['line'],
  75: ['script'],
}
