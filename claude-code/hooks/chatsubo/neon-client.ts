import type { ClientModule, RenderElement } from 'claude-code'

import { noise, running } from '../lib/field'
import type { Running } from '../lib/field'

const FRAME_MS = 150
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
    return frame % OPEN_CYCLE < OPEN_LIT ? 0 : 2
  }
  if (letter.glyph === FAULTY && frame % FAULT_CYCLE >= FAULT_CYCLE - FAULT_FRAMES) {
    return noise(SEED, frame, 7) < 0.5 ? 2 : 1
  }

  return noise(SEED, index, frame) < BUZZ_SHARE ? 1 : 0
}

/** A row of text from colored runs: neighbors of one color share an element. */
function rowOf(
  Text: (props: { color?: string; bold?: boolean; children: string }) => RenderElement,
  runs: readonly { glyph: string; color?: string }[],
  isBold: boolean,
): (string | RenderElement)[] {
  const children: (string | RenderElement)[] = []
  let text = ''
  let color: string | undefined
  const flush = () => {
    if (text) {
      children.push(color ? Text({ color, bold: isBold, children: text }) : text)
    }
    text = ''
  }
  for (const run of runs) {
    // A blank takes the color of what is before it, so a spaced word stays one run.
    if (run.glyph !== ' ' && run.color !== color) {
      flush()
      color = run.color
    }
    text += run.glyph
  }
  flush()

  return children
}

const Neon: ClientModule<null, Running> = (_, surface) => {
  const { Box, Text } = surface.elements
  const isStill = surface.isMotionReduced
  const frame = Math.floor(running(surface, FRAME_MS) / FRAME_MS)
  if (surface.columns < FEWEST_COLUMNS) {
    return Box({})
  }

  const sign: { glyph: string; color?: string }[] = []
  const pool: { glyph: string; color?: string }[] = []
  SIGN.forEach(({ glyph, hue }, index) => {
    if (!hue) {
      sign.push({ glyph, color: glyph === ' ' ? undefined : BRACKET })
      pool.push({ glyph: ' ' })
      return
    }
    const glow = isStill ? 0 : glowOf(index, frame)
    sign.push({ glyph, color: TUBES[hue][glow] })
    // A dark tube casts nothing, and the ground gives back only part of the rest.
    const isSwallowed =
      !isStill &&
      noise(SEED ^ 0x9e37, index, Math.floor(frame / 3)) < SWALLOWED_SHARE
    pool.push(
      glow === 2 || isSwallowed || glyph === ' '
        ? { glyph: ' ' }
        : { glyph, color: TUBES[hue][2] },
    )
  })
  const sway = isStill ? 0 : Math.floor(frame / SWAY_FRAMES) % 2

  return Box({
    flexDirection: 'column',
    children: [
      Text({
        wrap: 'truncate',
        children: [' '.repeat(INDENT), ...rowOf(Text, sign, true)],
      }),
      Text({
        wrap: 'truncate',
        children: [' '.repeat(INDENT + sway), ...rowOf(Text, pool, false)],
      }),
    ],
  })
}

export default Neon
