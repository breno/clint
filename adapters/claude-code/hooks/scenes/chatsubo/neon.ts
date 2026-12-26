import { noise } from '../../lib/cells.ts'
import type { Cell } from '../../lib/cells.ts'

export const NEON_FRAME_MS = 150
/** The sign, and under it what the wet ground gives back. */
export const NEON_ROWS = 2

const SEED = 0x7e09
/** The sign starts this far in from the left edge. */
const INDENT = 2
/** Narrower than this, no word of the sign would read. */
const FEWEST_COLUMNS = 12

type Hue = 'pink' | 'cyan' | 'amber'

/** Each tube from lit, to buzzing, to dark. The dark shade is also its reflection. */
const TUBES: Record<Hue, readonly [string, string, string]> = {
  pink: ['#ff3ddb', '#a3288d', '#4a1a42'],
  cyan: ['#55f4ff', '#2b8d98', '#173f45'],
  amber: ['#ffb84a', '#a36f26', '#49331a'],
}
/** The brackets that hold the name: unlit metal. */
const BRACKET = '#6b2f63'

/** The row's own color, the brackets, then each tube lit, buzzing and dark. */
export const NEON_INKS: readonly string[] = [
  BRACKET,
  BRACKET,
  ...TUBES.pink,
  ...TUBES.cyan,
  ...TUBES.amber,
]
const BRACKET_INK = 1
/** Where each tube's three inks start. */
const FIRST_INK: Record<Hue, number> = { pink: 2, cyan: 5, amber: 8 }
const DARK = 2

/** The whole OPEN goes out together, as a sign on a timer does: lit this long of each cycle. */
const OPEN_CYCLE = 26
const OPEN_LIT = 20
/** One tube is on its way out: it stutters for the last frames of each cycle. */
const FAULTY = 'U'
const FAULT_CYCLE = 47
const FAULT_FRAMES = 9
/** How often any other tube buzzes for a frame. */
const BUZZ_SHARE = 0.012
/** The reflection sways a column to and fro, and the wet ground swallows this share of it. */
const SWAY_FRAMES = 8
const SWALLOWED_SHARE = 0.3

type Letter = { glyph: string; hue: Hue | null }

function tube(text: string, hue: Hue | null): Letter[] {
  return [...text].map(glyph => ({ glyph, hue }))
}

export const SIGN: readonly Letter[] = [
  ...tube('\u257a\u2501 ', null),
  ...tube('C H A T S U B O', 'pink'),
  ...tube(' \u2501\u2578', null),
  ...tube('   ', null),
  ...tube('B A R', 'cyan'),
  ...tube('   ', null),
  ...tube('OPEN', 'amber'),
]

/** 0 is lit, 1 buzzing, 2 dark. A pure function of the letter and the frame. */
export function glowOf(index: number, frame: number): 0 | 1 | 2 {
  const letter = SIGN[index]
  if (!letter?.hue) {
    return 0
  }
  if (letter.hue === 'amber') {
    return frame % OPEN_CYCLE < OPEN_LIT ? 0 : DARK
  }
  if (letter.glyph === FAULTY && frame % FAULT_CYCLE >= FAULT_CYCLE - FAULT_FRAMES) {
    return noise(SEED, frame, 7) < 0.5 ? DARK : 1
  }

  return noise(SEED, index, frame) < BUZZ_SHARE ? 1 : 0
}

/**
 * The bar's sign at `frame`, inked by `NEON_INKS`: the tubes on the first row,
 * their reflection on the second. `isStill` holds every tube lit. A strip too
 * narrow for a word of it gets nothing.
 */
export function neon(columns: number, frame: number, isStill = false): Cell[] {
  if (columns < FEWEST_COLUMNS) {
    return []
  }
  const sway = isStill ? 0 : Math.floor(frame / SWAY_FRAMES) % 2
  const cells: Cell[] = []
  SIGN.forEach(({ glyph, hue }, index) => {
    const x = INDENT + index
    if (glyph === ' ' || x >= columns) {
      return
    }
    if (!hue) {
      cells.push({ x, y: 0, glyph, ink: BRACKET_INK, isBold: true })
      return
    }
    const glow = isStill ? 0 : glowOf(index, frame)
    cells.push({ x, y: 0, glyph, ink: FIRST_INK[hue] + glow, isBold: true })
    // A dark tube casts nothing, and the ground gives back only part of the rest.
    const isSwallowed =
      !isStill &&
      noise(SEED ^ 0x9e37, index, Math.floor(frame / 3)) < SWALLOWED_SHARE
    if (glow !== DARK && !isSwallowed && x + sway < columns) {
      cells.push({ x: x + sway, y: 1, glyph, ink: FIRST_INK[hue] + DARK })
    }
  })

  return cells
}
