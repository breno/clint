import { SCENES } from '../adapters/claude-code/hooks/scenes.ts'
import type { Cell } from '../adapters/claude-code/hooks/lib/cells.ts'
import { FRAME_MS, backdropOf, stripOf, stripRowsOf } from '../adapters/claude-code/hooks/lib/showing.ts'

/**
 * Draws the picture in the README: a few seconds of each scene, over and over,
 * around a line that a person begins and an agent ends, as an SVG.
 *
 *   node docs/preview.ts > docs/preview.svg
 *
 * The cells are the ones the scene code makes for a terminal this size, so the
 * picture changes only when a scene does.
 *
 * The frames of a panel stand side by side, as on a strip of film, and the
 * panel is a window one frame wide: the film moves on by a whole frame at a
 * time. Where nothing animates, the window shows the first frame.
 */

const COLUMNS = 84
const ROWS = 14
/** One cell, in the picture's own units. */
const WIDE = 9
const TALL = 19
const GAP = 14
const EDGE = 16
/** As many as make two rounds of the sign's OPEN, so that it goes round without a jump. */
const FRAMES = 78

const GROUND = '#0b0f17'
const FAINT = '#5b6577'
const PLAIN = '#c9d1dc'
/** What the person typed, apart from the agent's reply. */
const TYPED = '#8fb4dc'
const NAMES = ['xmas', 'winter', 'chatsubo'] as const

/**
 * How long each scene has run at its first frame. No fall comes round to where
 * it was, so these are moments, out of a day of them, whose pieces lie nearest
 * to where the last frame leaves them. In winter it is snowing, not raining; at
 * the bar the sign is whole, and the static rolls by at the end of the film.
 */
const STARTS: Record<(typeof NAMES)[number], number> = {
  xmas: 2_770_500,
  winter: 2_335_200,
  chatsubo: 73_973_100,
}

/**
 * What is said in each panel: a line that suits the scene, which the person
 * begins and the agent ends, and where the line is from.
 */
const EXCHANGES: Record<(typeof NAMES)[number], { asked: string; reply: string; from: string }> = {
  xmas: {
    asked: "'Twas the night before Christmas, when all through the house",
    reply: 'Not a creature was stirring, not even a mouse;',
    from: 'Clement Clarke Moore, A Visit from St. Nicholas',
  },
  winter: {
    asked: 'Yes, the newspapers were right:',
    reply: 'snow was general all over Ireland.',
    from: 'James Joyce, The Dead',
  },
  chatsubo: {
    asked: 'The sky above the port',
    reply: 'was the color of television, tuned to a dead channel.',
    from: 'William Gibson, Neuromancer',
  },
}

type Mark = { x: number; y: number; glyph: string; color: string; isBold?: boolean }

/** A line of text as marks, one a character. */
function written(text: string, x: number, y: number, color: string): Mark[] {
  return [...text].flatMap((glyph, at) => (glyph === ' ' ? [] : [{ x: x + at, y, glyph, color }]))
}

/** One mark to a place, as in Claude Code: the higher ink wins, then the later cell. What is off the grid is left out. */
function inked({ cells, inks }: { cells: Cell[]; inks: readonly string[] }, top: number): Mark[] {
  const places = new Map<string, Cell>()
  for (const cell of cells) {
    const place = `${cell.x} ${cell.y}`
    const there = places.get(place)
    if (cell.x >= 0 && cell.x < COLUMNS && cell.y >= 0 && (!there || cell.ink >= there.ink)) {
      places.set(place, cell)
    }
  }

  return [...places.values()].map(cell => ({ ...cell, y: cell.y + top, color: inks[cell.ink] ?? PLAIN }))
}

/** What stays put in a panel: the scene's name, the exchange, the scene's word, and a prompt. */
function wordsOf(name: (typeof NAMES)[number]): Mark[] {
  const { asked, reply, from } = EXCHANGES[name]

  return [
    ...written(`/${name}`, 1, 1, FAINT),
    ...written('>', 1, 3, FAINT),
    ...written(asked, 3, 3, TYPED),
    ...written('\u25cf', 1, 5, PLAIN),
    ...written(reply, 3, 5, PLAIN),
    ...written(from, 3, 6, FAINT),
    ...written(`\u273b ${SCENES[name].doing[0]}\u2026`, 1, 8, PLAIN),
    ...written('>', 1, ROWS - 1, FAINT),
    { x: 3, y: ROWS - 1, glyph: '\u2588', color: PLAIN },
  ]
}

/** What moves in a panel: the scene's backdrop and its strip after `ms`, around `words`. */
function sceneOf(name: (typeof NAMES)[number], ms: number, words: Mark[]): Mark[] {
  const fall = ROWS - 1 - stripRowsOf(name)
  // As in a terminal: the fall keeps two cells clear of anything written.
  const isOpen = ({ x, y }: Cell) => y < fall && !words.some(mark => mark.y === y && Math.abs(mark.x - x) <= 2)
  const backdrop = backdropOf({ scene: name, fall: 'heavy' }, COLUMNS, fall, ms, true)

  return [
    ...inked({ ...backdrop, cells: backdrop.cells.filter(isOpen) }, 0),
    ...inked(stripOf(name, COLUMNS, ms), fall),
  ]
}

/** Marks as SVG: one element for all those of a row that look alike, with a place for each glyph. */
function drawn(marks: Mark[]): string {
  const alike = new Map<string, Mark[]>()
  for (const mark of marks) {
    const look = `y="${mark.y * TALL}" fill="${mark.color}"${mark.isBold ? ' font-weight="bold"' : ''}`
    alike.set(look, [...(alike.get(look) ?? []), mark])
  }

  return [...alike]
    .map(([look, of]) => {
      const glyphs = of.map(({ glyph }) => glyph).join('').replaceAll('&', '&amp;').replaceAll('<', '&lt;')

      return `<text x="${of.map(({ x }) => x * WIDE).join(' ')}" ${look}>${glyphs}</text>`
    })
    .join('')
}

const width = COLUMNS * WIDE + 2 * EDGE
const high = ROWS * TALL + 2 * EDGE
const height = NAMES.length * high + (NAMES.length - 1) * GAP
const seconds = (FRAMES * FRAME_MS) / 1_000

const lines = [
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img" font-family="ui-monospace, SFMono-Regular, Menlo, Consolas, 'DejaVu Sans Mono', monospace" font-size="14" text-anchor="middle">`,
  '  <title>The three scenes: xmas, winter and chatsubo</title>',
  '  <style>',
  `    .film { animation: film ${seconds}s steps(${FRAMES}) infinite }`,
  `    @keyframes film { to { transform: translateX(-${FRAMES * width}px) } }`,
  '    @media (prefers-reduced-motion: reduce) { .film { animation: none } }',
  '  </style>',
  // Nothing of a panel shows outside it: the rest of its film would.
  `  <clipPath id="panel"><rect width="${width}" height="${high}" rx="12"/></clipPath>`,
]
NAMES.forEach((name, at) => {
  const words = wordsOf(name)
  lines.push(`  <g transform="translate(0 ${at * (high + GAP)})" clip-path="url(#panel)">`)
  lines.push(`    <rect width="${width}" height="${high}" fill="${GROUND}"/>`)
  // From here a glyph's place is its cell's, counted from the middle of the first.
  lines.push(`    <g transform="translate(${EDGE + WIDE / 2} ${EDGE + 14})">`)
  lines.push('      <g class="film">')
  for (let frame = 0; frame < FRAMES; frame++) {
    const marks = sceneOf(name, STARTS[name] + frame * FRAME_MS, words)
    lines.push(`        <g transform="translate(${frame * width})">${drawn(marks)}</g>`)
  }
  lines.push('      </g>')
  lines.push(`      ${drawn(words)}`)
  lines.push('    </g>')
  lines.push('  </g>')
})
lines.push('</svg>')
process.stdout.write(`${lines.join('\n')}\n`)
