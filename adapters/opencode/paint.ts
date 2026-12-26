import type { Cell } from '../claude-code/hooks/lib/cells'

/**
 * The part of an OpenTUI frame the painter reads and writes. `Color` is
 * whatever the frame takes for one: the painter only hands it back.
 */
export type Frame<Color> = {
  readonly width: number
  readonly height: number
  readonly buffers: { readonly char: Uint32Array; readonly bg: Uint16Array }
  setCellWithAlphaBlending(
    x: number,
    y: number,
    char: string,
    fg: Color,
    bg: Color,
    attributes?: number,
  ): void
}

/** What of a frame can be read. */
export type Surface = Pick<Frame<unknown>, 'width' | 'height' | 'buffers'>

/** The background most of a frame stands on, as the frame stores it; none where it cannot be read. */
export type Ground = readonly [number, number, number, number] | undefined

const SPACE = 32
/** A fall keeps this many blank cells between itself and anything written. */
const MARGIN = 2
/** The ground is judged from one cell in this many, each way. */
const SAMPLE_COLUMNS = 5
const SAMPLE_ROWS = 2

function isBlank(frame: Frame<unknown>, x: number, y: number): boolean {
  if (x < 0 || x >= frame.width) {
    return true
  }
  const char = frame.buffers.char[y * frame.width + x]

  return char === SPACE || char === 0
}

/** How many numbers the frame keeps for one cell's background, if it is a count this can read. */
function strideOf(frame: Surface): number {
  const stride = frame.buffers.bg.length / (frame.width * frame.height)

  return Number.isInteger(stride) && stride >= 4 ? stride : 0
}

/**
 * The open background: the color more of the frame's cells stand on than any
 * other. Panels, the prompt and a dialog stand on their own, so a fall leaves
 * them alone.
 */
export function groundOf(frame: Surface): Ground {
  const stride = strideOf(frame)
  if (stride === 0) {
    return undefined
  }
  const { bg } = frame.buffers
  const seen = new Map<string, { count: number; at: number }>()
  let most: { count: number; at: number } | undefined
  for (let y = 0; y < frame.height; y += SAMPLE_ROWS) {
    for (let x = 0; x < frame.width; x += SAMPLE_COLUMNS) {
      const at = (y * frame.width + x) * stride
      const key = `${bg[at]},${bg[at + 1]},${bg[at + 2]},${bg[at + 3]}`
      const entry = seen.get(key) ?? { count: 0, at }
      entry.count++
      seen.set(key, entry)
      if (!most || entry.count > most.count) {
        most = entry
      }
    }
  }
  if (!most) {
    return undefined
  }

  return [
    bg[most.at] ?? 0,
    bg[most.at + 1] ?? 0,
    bg[most.at + 2] ?? 0,
    bg[most.at + 3] ?? 0,
  ]
}

function isOnGround(
  frame: Frame<unknown>,
  ground: Ground,
  x: number,
  y: number,
): boolean {
  if (!ground) {
    return true
  }
  const { bg } = frame.buffers
  const at = (y * frame.width + x) * strideOf(frame)

  return (
    bg[at] === ground[0] &&
    bg[at + 1] === ground[1] &&
    bg[at + 2] === ground[2] &&
    bg[at + 3] === ground[3]
  )
}

/**
 * Paints a fall into the open cells of a frame: blank, on the open
 * background, and with blanks on both sides, so nothing lands on a word or
 * between two. Where two cells share a place, the higher ink wins. `clear` is
 * a background that lets the cell's own show through. A caller whose frame
 * has not changed since the last fall may pass the ground it found then.
 *
 * Returns how many cells it painted.
 */
export function paintFall<Color>(
  frame: Frame<Color>,
  cells: readonly Cell[],
  inks: readonly Color[],
  clear: Color,
  ground: Ground = groundOf(frame),
): number {
  const top = new Map<number, Cell>()
  for (const cell of cells) {
    if (cell.x < 0 || cell.x >= frame.width || cell.y < 0 || cell.y >= frame.height) {
      continue
    }
    const at = cell.y * frame.width + cell.x
    const there = top.get(at)
    if (!there || cell.ink > there.ink) {
      top.set(at, cell)
    }
  }

  let painted = 0
  for (const { x, y, glyph, ink } of top.values()) {
    const fg = inks[ink]
    if (fg === undefined || !isOnGround(frame, ground, x, y)) {
      continue
    }
    let isOpen = true
    for (let beside = -MARGIN; beside <= MARGIN && isOpen; beside++) {
      isOpen = isBlank(frame, x + beside, y)
    }
    if (isOpen) {
      frame.setCellWithAlphaBlending(x, y, glyph, fg, clear)
      painted++
    }
  }

  return painted
}

/**
 * Paints a strip's cells with its corner at `left`, `top`, no wider than
 * `width`. The strip's rows are its own, so it paints over whatever is there
 * and keeps only the background. `bold` is the attribute a bold cell takes.
 *
 * Returns how many cells it painted.
 */
export function paintStrip<Color>(
  frame: Frame<Color>,
  cells: readonly Cell[],
  inks: readonly Color[],
  clear: Color,
  place: { left: number; top: number; width: number; bold: number },
): number {
  let painted = 0
  for (const { x, y, glyph, ink, isBold } of cells) {
    const fg = inks[ink]
    const column = place.left + x
    const row = place.top + y
    if (
      fg === undefined ||
      x < 0 ||
      x >= place.width ||
      column < 0 ||
      column >= frame.width ||
      row < 0 ||
      row >= frame.height
    ) {
      continue
    }
    frame.setCellWithAlphaBlending(
      column,
      row,
      glyph,
      fg,
      clear,
      isBold ? place.bold : 0,
    )
    painted++
  }

  return painted
}
