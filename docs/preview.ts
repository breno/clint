import { SCENES, isFall, isSceneName } from '../adapters/claude-code/hooks/scenes.ts'
import type { SceneName } from '../adapters/claude-code/hooks/scenes.ts'
import type { Cell } from '../adapters/claude-code/hooks/lib/cells.ts'
import { FRAME_MS, backdropOf, stripOf, stripRowsOf } from '../adapters/claude-code/hooks/lib/showing.ts'
import type { Showing } from '../adapters/claude-code/hooks/lib/showing.ts'

/**
 * Draws a scene's picture in the README: a few seconds of the scene, over and
 * over, around a line that a person begins and an agent ends, as an SVG. A
 * picture is named by what a person types for it: a scene, and a storm where
 * it is one.
 *
 *   node docs/preview.ts xmas > docs/xmas.svg
 *   node docs/preview.ts winter storm > docs/winter-storm.svg
 *
 * The cells are the ones the scene code makes for a terminal this size, so a
 * picture changes only when its scene does.
 *
 * The frames stand side by side, as on a strip of film, and the picture is a
 * window one frame wide: the film moves on by a whole frame at a time. Where
 * nothing animates, the window shows the first frame.
 */

const COLUMNS = 84
const ROWS = 14
/** One cell, in the picture's own units. */
const WIDE = 9
const TALL = 19
const EDGE = 16
/** As many as make two rounds of the sign's OPEN, so that it goes round without a jump. */
const FRAMES = 78

const GROUND = '#0b0f17'
const FAINT = '#5b6577'
const PLAIN = '#c9d1dc'
/** The scene's name, which has to stand out from whatever falls around it. */
const BRIGHT = '#ffffff'
/** What the person typed, apart from the agent's reply. */
const TYPED = '#8fb4dc'

/**
 * How long each scene has run at its first frame. No fall comes round to where
 * it was, so these are moments, out of a few days of them, whose pieces lie
 * nearest to where the last frame leaves them. In winter it is snowing, not
 * raining; at the bar the sign is whole, and the static rolls by at the end of
 * the film; in the swamp a pair of eyes is about to come up.
 */
const STARTS: Record<string, number> = {
  xmas: 2_770_500,
  winter: 2_335_200,
  chatsubo: 73_973_100,
  inferno: 31_788_600,
  swamp: 520_283_000,
  'winter storm': 5_429_100,
  construct: 92_701_600,
}

/**
 * What is said in each picture: a line that suits the scene, which the person
 * begins and the agent ends, and where the line is from.
 */
const EXCHANGES: Record<string, { asked: string; reply: string; from: string }> = {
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
  'winter storm': {
    asked: 'Blow, winds, and crack your cheeks!',
    reply: 'Rage! Blow!',
    from: 'William Shakespeare, King Lear',
  },
  chatsubo: {
    asked: 'The sky above the port',
    reply: 'was the color of television, tuned to a dead channel.',
    from: 'William Gibson, Neuromancer',
  },
  inferno: {
    asked: 'Midway upon the journey of our life',
    reply: 'I found myself within a forest dark,',
    from: 'Dante, Inferno, translated by Longfellow',
  },
  swamp: {
    asked: "He's just a ghost.",
    reply: 'A ghost dressed in weeds.',
    from: 'Alan Moore, Swamp Thing',
  },
  construct: {
    asked: 'It may well be doubted whether human ingenuity can construct an enigma',
    reply: 'of the kind which human ingenuity may not, by proper application, resolve.',
    from: 'Edgar Allan Poe, The Gold-Bug',
  },
}

const [name, fall = 'heavy'] = process.argv.slice(2)
const typed = process.argv.slice(2).join(' ')
const exchange = EXCHANGES[typed]
const start = STARTS[typed]
if (!isSceneName(name) || !isFall(fall) || !exchange || start === undefined) {
  console.error(`usage: node docs/preview.ts <${Object.keys(EXCHANGES).join('|')}> > docs/<picture>.svg`)
  process.exit(1)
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

/** What stays put: how the scene is asked for, the exchange, the scene's word, and a prompt. */
function wordsOf(name: SceneName, { asked, reply, from }: { asked: string; reply: string; from: string }): Mark[] {
  return [
    ...written(`scene ${typed}`, 1, 1, BRIGHT).map(mark => ({ ...mark, isBold: true })),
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

/** What moves: the scene's backdrop and its strip after `ms`, around `words`. */
function sceneOf(name: SceneName, fall: Showing['fall'], ms: number, words: Mark[]): Mark[] {
  const foot = ROWS - 1 - stripRowsOf(name)
  // As in a terminal: the fall keeps two cells clear of anything written.
  const isOpen = ({ x, y }: Cell) => y < foot && !words.some(mark => mark.y === y && Math.abs(mark.x - x) <= 2)
  const backdrop = backdropOf({ scene: name, fall }, COLUMNS, foot, ms, true)

  return [
    ...inked({ ...backdrop, cells: backdrop.cells.filter(isOpen) }, 0),
    ...inked(stripOf(name, COLUMNS, ms), foot),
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
const height = ROWS * TALL + 2 * EDGE
const seconds = (FRAMES * FRAME_MS) / 1_000

const lines = [
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img" font-family="ui-monospace, SFMono-Regular, Menlo, Consolas, 'DejaVu Sans Mono', monospace" font-size="14" text-anchor="middle">`,
  `  <title>The ${typed} scene</title>`,
  '  <style>',
  `    .film { animation: film ${seconds}s steps(${FRAMES}) infinite }`,
  `    @keyframes film { to { transform: translateX(-${FRAMES * width}px) } }`,
  '    @media (prefers-reduced-motion: reduce) { .film { animation: none } }',
  '  </style>',
  // Nothing shows outside the picture: the rest of its film would.
  `  <clipPath id="panel"><rect width="${width}" height="${height}" rx="12"/></clipPath>`,
  '  <g clip-path="url(#panel)">',
  `    <rect width="${width}" height="${height}" fill="${GROUND}"/>`,
  // From here a glyph's place is its cell's, counted from the middle of the first.
  `    <g transform="translate(${EDGE + WIDE / 2} ${EDGE + 14})">`,
  '      <g class="film">',
]
const words = wordsOf(name, exchange)
for (let frame = 0; frame < FRAMES; frame++) {
  const marks = sceneOf(name, fall, start + frame * FRAME_MS, words)
  lines.push(`        <g transform="translate(${frame * width})">${drawn(marks)}</g>`)
}
lines.push('      </g>', `      ${drawn(words)}`, '    </g>', '  </g>', '</svg>')
process.stdout.write(`${lines.join('\n')}\n`)
