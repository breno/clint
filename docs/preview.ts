import { SCENES } from '../claude-code/hooks/scenes.ts'
import type { Cell } from '../claude-code/hooks/lib/cells.ts'
import { backdropOf, stripOf, stripRowsOf } from '../claude-code/hooks/lib/showing.ts'

/**
 * Draws the picture in the README: each scene at one moment, as an SVG.
 *
 *   node docs/preview.ts > docs/preview.svg
 *
 * The cells are the ones the scene code makes for a terminal this size, so the
 * picture changes only when a scene does.
 */

const COLUMNS = 84
const ROWS = 11
/** One cell, in the picture's own units. */
const WIDE = 9
const TALL = 19
const GAP = 14
const EDGE = 16
/** The moment drawn: one where the sign is whole and the snow has not turned to rain. */
const MS = 6_000

const GROUND = '#0b0f17'
const FAINT = '#5b6577'
const PLAIN = '#c9d1dc'
const NAMES = ['xmas', 'winter', 'chatsubo'] as const

type Mark = { x: number; y: number; glyph: string; color: string; isBold?: boolean }

/** A line of text as marks, one a character. */
function written(text: string, x: number, y: number, color: string): Mark[] {
  return [...text].flatMap((glyph, at) => (glyph === ' ' ? [] : [{ x: x + at, y, glyph, color }]))
}

/** One scene as a terminal would show it: its word, its backdrop, its strip, and a prompt. */
function panel(name: (typeof NAMES)[number]): Mark[] {
  const strip = stripRowsOf(name)
  const fall = ROWS - 1 - strip
  const text = [
    ...written(`/${name}`, 2, 1, FAINT),
    ...written(`\u273b ${SCENES[name].doing[0]}\u2026`, 2, 3, PLAIN),
    ...written('>', 1, ROWS - 1, FAINT),
    { x: 3, y: ROWS - 1, glyph: '\u2588', color: PLAIN },
  ]
  // As in a terminal: the fall keeps two cells clear of anything written.
  const isOpen = ({ x, y }: Cell) => y < fall && !text.some(mark => mark.y === y && Math.abs(mark.x - x) <= 2)
  const inked = ({ cells, inks }: { cells: Cell[]; inks: readonly string[] }, top: number): Mark[] =>
    cells.map(cell => ({ ...cell, y: cell.y + top, color: inks[cell.ink] ?? PLAIN }))
  const backdrop = backdropOf({ scene: name, fall: 'heavy' }, COLUMNS, fall, MS, true)

  return [
    ...inked({ ...backdrop, cells: backdrop.cells.filter(isOpen) }, 0),
    ...inked(stripOf(name, COLUMNS, MS), fall),
    ...text,
  ]
}

const width = COLUMNS * WIDE + 2 * EDGE
const high = ROWS * TALL + 2 * EDGE
const height = NAMES.length * high + (NAMES.length - 1) * GAP

const lines = [
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img">`,
  '  <title>The three scenes: xmas, winter and chatsubo</title>',
  '  <style>text { font: 14px ui-monospace, SFMono-Regular, Menlo, Consolas, "DejaVu Sans Mono", monospace; text-anchor: middle }</style>',
]
NAMES.forEach((name, at) => {
  const top = at * (high + GAP)
  // Nothing of a panel shows outside it: a tall glyph on its first row would.
  lines.push(`  <clipPath id="${name}"><rect y="${top}" width="${width}" height="${high}" rx="12"/></clipPath>`)
  lines.push(`  <rect y="${top}" width="${width}" height="${high}" rx="12" fill="${GROUND}"/>`)
  lines.push(`  <g clip-path="url(#${name})">`)
  for (const { x, y, glyph, color, isBold } of panel(name)) {
    const left = EDGE + x * WIDE + WIDE / 2
    const base = top + EDGE + y * TALL + 14
    const bold = isBold ? ' font-weight="bold"' : ''
    const shown = glyph.replace('&', '&amp;').replace('<', '&lt;')
    lines.push(`    <text x="${left}" y="${base}" fill="${color}"${bold}>${shown}</text>`)
  }
  lines.push('  </g>')
})
lines.push('</svg>')
process.stdout.write(`${lines.join('\n')}\n`)
