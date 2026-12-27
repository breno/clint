import { SCENES, isFall, isSceneName } from '../adapters/claude-code/hooks/scenes.ts'
import type { SceneName } from '../adapters/claude-code/hooks/scenes.ts'
import type { Cell } from '../adapters/claude-code/hooks/lib/cells.ts'
import { FRAME_MS, backdropOf, stripOf, stripRowsOf } from '../adapters/claude-code/hooks/lib/showing.ts'
import type { Showing } from '../adapters/claude-code/hooks/lib/showing.ts'
import { linesOf } from '../cli/pick.ts'
import { frameOf } from '../cli/play.ts'

/**
 * Draws a picture for the README, as an SVG: a few seconds of a scene, over
 * and over, around a line that a person begins and an agent ends. A picture
 * is named by what a person types for it: a scene, and a storm where it is
 * one. With `pick` before them, it is `clint pick` open on that scene.
 *
 *   node docs/preview.ts xmas > docs/xmas.svg
 *   node docs/preview.ts winter storm > docs/winter-storm.svg
 *   node docs/preview.ts pick matrix > docs/pick.svg
 *
 * The cells are the ones the scene code makes for a terminal this size, and
 * the picker is the window that `clint pick` paints, so a picture changes
 * only when its scene or the picker does.
 *
 * The frames stand side by side, as on a strip of film, and the picture is a
 * window one frame wide: the film moves on by a whole frame at a time. Where
 * nothing animates, the window shows the first frame.
 */

const COLUMNS = 84
const ROWS = 14
/** The picker's window is taller: its box needs twenty rows. */
const PICK_ROWS = 20
/** One cell, in the picture's own units. */
const WIDE = 9
const TALL = 19
const EDGE = 16

/**
 * Each picture's own colors, as a terminal tab has its own: the ground, the
 * text, what is faint in it, and what the person typed, apart from the agent's
 * reply. On a light ground a scene takes its colors for a light theme.
 */
const LOOKS: Record<string, readonly [ground: string, text: string, faint: string, typed: string]> = {
  xmas: ['#0f2a1e', '#f2e6c4', '#7f9c84', '#f0c26a'],
  winter: ['#243154', '#e9eefb', '#8e9cc6', '#b3d1f3'],
  'winter storm': ['#10213f', '#dfe8ff', '#7a8fbe', '#a8cdf2'],
  'chatsubo storm': ['#17102e', '#e3d4ff', '#8c7ab6', '#7fe7f2'],
  'inferno storm': ['#3d1e0a', '#ffe0c4', '#bd8d60', '#ffc061'],
  swamp: ['#0c2228', '#cfe8d8', '#648f8a', '#a5ec8e'],
  matrix: ['#f1ecd9', '#1f4d2e', '#5f6e5a', '#8a3b12'],
  'pick matrix': ['#04110a', '#c6f7d2', '#3f8f5a', '#6dff8f'],
}

/**
 * How long each scene has run at its first frame. No fall comes round to where
 * it was, so these are moments, out of a few days of them, whose pieces lie
 * nearest to where the last frame leaves them. In winter it is snowing, not
 * raining; at the bar the static rolls by half way through the film; in the
 * swamp a pair of eyes is about to come up.
 */
const STARTS: Record<string, number> = {
  xmas: 2_770_500,
  winter: 2_335_200,
  'winter storm': 792_200,
  'chatsubo storm': 242_680_400,
  'inferno storm': 30_282_800,
  swamp: 520_283_000,
  matrix: 92_701_600,
  'pick matrix': 2_155_000,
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
  'chatsubo storm': {
    asked: 'The sky above the port',
    reply: 'was the color of television, tuned to a dead channel.',
    from: 'William Gibson, Neuromancer',
  },
  'inferno storm': {
    asked: 'Midway upon the journey of our life',
    reply: 'I found myself within a forest dark,',
    from: 'Dante, Inferno, translated by Longfellow',
  },
  swamp: {
    asked: "He's just a ghost.",
    reply: 'A ghost dressed in weeds.',
    from: 'Alan Moore, Swamp Thing',
  },
  matrix: {
    asked: 'It may well be doubted whether human ingenuity can construct an enigma',
    reply: 'of the kind which human ingenuity may not, by proper application, resolve.',
    from: 'Edgar Allan Poe, The Gold-Bug',
  },
}

const said = process.argv.slice(2)
const typed = said.join(' ')
const isPick = said[0] === 'pick'
const [name, fall = 'heavy'] = isPick ? said.slice(1) : said
const exchange = EXCHANGES[typed]
const start = STARTS[typed]
const look = LOOKS[typed]
if (!isSceneName(name) || !isFall(fall) || start === undefined || !look || (!exchange && !isPick)) {
  console.error(`usage: node docs/preview.ts <${Object.keys(STARTS).join('|')}> > docs/<picture>.svg`)
  process.exit(1)
}
const [GROUND, PLAIN, FAINT, TYPED] = look
const isDark = parseInt(GROUND.slice(1, 3), 16) < 128
/** The scene's name, which has to stand out from whatever falls around it. */
const BRIGHT = isDark ? '#ffffff' : '#000000'
/**
 * As many as make two rounds of the sign's OPEN, so that it goes round without
 * a jump. One round where more is drawn: in a storm, and in the picker's window.
 */
const FRAMES = isPick || fall === 'storm' ? 39 : 78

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

/** The scene's backdrop and its strip after `ms`, around `words`, and the words. */
function sceneOf(name: SceneName, fall: Showing['fall'], ms: number, words: Mark[]): Mark[] {
  const foot = ROWS - 1 - stripRowsOf(name)
  // As in a terminal: the fall keeps two cells clear of anything written.
  const isOpen = ({ x, y }: Cell) => y < foot && !words.some(mark => mark.y === y && Math.abs(mark.x - x) <= 2)
  const backdrop = backdropOf({ scene: name, fall }, COLUMNS, foot, ms, isDark)

  return [
    ...inked({ ...backdrop, cells: backdrop.cells.filter(isOpen) }, 0),
    ...inked(stripOf(name, COLUMNS, ms), foot),
    ...words,
  ]
}

/** The window `clint pick` paints after `ms`, as marks: a color code inks what follows it on its row. */
function pickerOf(name: SceneName, fall: Showing['fall'], ms: number): Mark[] {
  const window = { columns: COLUMNS, rows: PICK_ROWS }
  const painted = frameOf({ scene: name, fall, ...window, ms, isDark, depth: 'true', lines: linesOf({ scene: name, fall }, window) })

  return painted.flatMap((row, y) => {
    const marks: Mark[] = []
    let ink = { color: PLAIN, isBold: false }
    let x = 0
    for (const [, codes, glyph = ' '] of row.matchAll(/\x1b\[([\d;]*)m|(.)/gu)) {
      if (codes === undefined) {
        marks.push({ x: x++, y, glyph, ...ink })
      } else {
        const rgb = /38;2;([\d;]+)/.exec(codes)?.[1]
        ink = { color: rgb ? `rgb(${rgb.replaceAll(';', ',')})` : PLAIN, isBold: codes.startsWith('0;1') }
      }
    }

    return marks.filter(({ glyph }) => glyph !== ' ')
  })
}

/** Marks as SVG: one element for all those that look alike, with a place for each glyph. */
function drawn(marks: Mark[]): string {
  const alike = new Map<string, Mark[]>()
  for (const mark of marks) {
    const look = `fill="${mark.color}"${mark.isBold ? ' font-weight="bold"' : ''}`
    alike.set(look, [...(alike.get(look) ?? []), mark])
  }

  return [...alike]
    .map(([look, of]) => {
      const glyphs = of.map(({ glyph }) => glyph).join('').replaceAll('&', '&amp;').replaceAll('<', '&lt;')
      const places = (at: (mark: Mark) => number) => of.map(at).join(' ')

      return `<text x="${places(({ x }) => x * WIDE)}" y="${places(({ y }) => y * TALL)}" ${look}>${glyphs}</text>`
    })
    .join('')
}

const words = exchange ? wordsOf(name, exchange) : []
const film = Array.from({ length: FRAMES }, (_, frame) => {
  const ms = start + frame * FRAME_MS

  return isPick ? pickerOf(name, fall, ms) : sceneOf(name, fall, ms, words)
})
// What is the same in every frame is drawn once, over the film.
const told = ({ x, y, glyph, color, isBold }: Mark) => `${x} ${y} ${glyph} ${color} ${isBold}`
const times = new Map<string, number>()
for (const mark of film.flat()) {
  times.set(told(mark), (times.get(told(mark)) ?? 0) + 1)
}
const isStill = (mark: Mark) => times.get(told(mark)) === FRAMES

const width = COLUMNS * WIDE + 2 * EDGE
const height = (isPick ? PICK_ROWS : ROWS) * TALL + 2 * EDGE
const seconds = (FRAMES * FRAME_MS) / 1_000

const lines = [
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img" font-family="ui-monospace, SFMono-Regular, Menlo, Consolas, 'DejaVu Sans Mono', monospace" font-size="14" text-anchor="middle">`,
  `  <title>${isPick ? `clint pick, open on the ${name} scene` : `The ${typed} scene`}</title>`,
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
  ...film.map((marks, frame) => `        <g transform="translate(${frame * width})">${drawn(marks.filter(mark => !isStill(mark)))}</g>`),
  '      </g>',
  `      ${drawn((film[0] ?? []).filter(isStill))}`,
  '    </g>',
  // A line round it, for a page whose own ground is near the picture's.
  `    <rect x=".5" y=".5" width="${width - 1}" height="${height - 1}" rx="11.5" fill="none" stroke="${PLAIN}" stroke-opacity=".14"/>`,
  '  </g>',
  '</svg>',
]
process.stdout.write(`${lines.join('\n')}\n`)
