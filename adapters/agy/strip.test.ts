import assert from 'node:assert/strict'
import { test } from 'node:test'

import { NAMES, SCENES } from '../claude-code/hooks/scenes.ts'
import { NOTHING } from '../claude-code/hooks/lib/showing.ts'
import { SPELL_MS } from '../claude-code/hooks/lib/weather.ts'
import { painted, statusOf } from './strip.ts'
import type { Moment } from './strip.ts'

const CHATSUBO = { scene: 'chatsubo', fall: 'normal' } as const
const XMAS = { scene: 'xmas', fall: 'normal' } as const
const WINTER = { scene: 'winter', fall: 'normal' } as const
const EVERY = NAMES.map(scene => ({ scene, fall: 'normal' }) as const)

const FLAKES = /^[ '\u00b7.*\u2745\u2746\u273b]+$/
const DROP = /[\u2575\u2577\u2502]/
/** Far to near, as the terminal is told them. */
const SNOW = {
  dark: ['74;82;97', '135;145;163', '232;236;243'],
  light: ['195;201;212', '139;148;165', '63;70;84'],
}

/** A moment of the chatsubo scene on a dark, idle, 80-column terminal, but for what is given. */
function at(moment: Partial<Moment>): Moment {
  return {
    showing: CHATSUBO,
    columns: 80,
    ms: 0,
    isDark: true,
    isWorking: false,
    conversation: 'one',
    ...moment,
  }
}

/** What a terminal shows of a line: its text, without the colors. */
function plain(text: string): string {
  return text.replace(/\x1b\[[0-9;]*m/g, '')
}

/** The colors a line sets, in the order it sets them. */
function colors(text: string): string[] {
  return [...text.matchAll(/38;2;(\d+;\d+;\d+)m/g)].map(([, color]) => color ?? '')
}

test('chatsubo is the sign over its reflection, each tube in its own color', () => {
  const [sign, reflection, ...more] = statusOf(at({})).split('\n')

  assert.equal(
    sign,
    '  \x1b[0;1;38;2;107;47;99m\u257a\u2501 \x1b[0;1;38;2;255;61;219mC H A T S U B O ' +
      '\x1b[0;1;38;2;107;47;99m\u2501\u2578   \x1b[0;1;38;2;85;244;255mB A R   ' +
      '\x1b[0;1;38;2;255;184;74mOPEN\x1b[0m',
  )
  assert.equal(plain(reflection ?? ''), '     C H A T S U B O      B A      PEN')
  assert.deepEqual(colors(reflection ?? ''), ['74;26;66', '23;63;69', '73;51;26'])
  assert.deepEqual(more, [])
})

test('the sign moves on with the clock: three seconds in, OPEN is out', () => {
  const [sign, reflection] = statusOf(at({ ms: 3000 })).split('\n')

  assert.equal(plain(sign ?? ''), '  \u257a\u2501 C H A T S U B O \u2501\u2578   B A R   OPEN')
  assert.equal(colors(sign ?? '').at(-1), '73;51;26')
  assert.equal(plain(reflection ?? ''), '     C H   T S U B O      B A R')
})

test('xmas is a wire and a bulb under each sag of it', () => {
  const [wire, bulbs, ...more] = statusOf(at({ showing: XMAS, columns: 24 })).split('\n')

  assert.equal(plain(wire ?? ''), '\u23ba\u23bb\u23bc\u23bd\u23bc\u23bb'.repeat(4))
  assert.equal(plain(bulbs ?? ''), '   \u25cf     \u25cf     \u25cf     \u25cf')
  // Red and yellow glowing, green nearly out, blue glowing.
  assert.deepEqual(colors(bulbs ?? ''), ['255;75;75', '255;210;74', '37;102;52', '90;169;255'])
  // The wire is green, but for where a glowing bulb lights it.
  assert.deepEqual(colors(wire ?? ''), [
    '63;125;74',
    '255;75;75',
    '63;125;74',
    '255;210;74',
    '63;125;74',
    '90;169;255',
    '63;125;74',
  ])
  assert.deepEqual(more, [])
})

test('winter, with no strip of its own, is one row of its flakes', () => {
  const row = statusOf(at({ showing: WINTER, columns: 40 }))

  assert.equal(row, [
    '  \x1b[0;38;2;74;82;97m.      \x1b[0;38;2;232;236;243m\u273b ',
    '\x1b[0;38;2;135;145;163m.   \x1b[0;38;2;232;236;243m*',
    "\x1b[0;38;2;74;82;97m.         \x1b[0;38;2;135;145;163m'\x1b[0m",
  ].join(''))
  assert.notEqual(statusOf(at({ showing: WINTER, columns: 40, ms: 100_000 })), row)
})

test('the flakes take the theme\'s inks, and a heavier fall has more of them', () => {
  const dusk = statusOf(at({ showing: WINTER, columns: 120 }))
  const day = statusOf(at({ showing: WINTER, columns: 120, isDark: false }))
  const flakes = (fall: 'light' | 'heavy') =>
    plain(statusOf(at({ showing: { scene: 'winter', fall }, columns: 120 }))).replace(/ /g, '').length

  assert.match(plain(dusk), FLAKES)
  assert.deepEqual([...new Set(colors(dusk))].sort(), [...SNOW.dark].sort())
  assert.deepEqual([...new Set(colors(day))].sort(), [...SNOW.light].sort())
  assert.equal(plain(day), plain(dusk))
  assert.ok(flakes('heavy') > flakes('light') * 2)
})

test('winter\'s row snows, and rains in its spells of rain', () => {
  const rows = Array.from({ length: 24 }, (_, spell) =>
    plain(statusOf(at({ showing: WINTER, columns: 120, ms: spell * SPELL_MS }))),
  )

  assert.ok(rows.some(row => FLAKES.test(row)))
  assert.ok(rows.some(row => DROP.test(row) && !/['*]/.test(row)))
  assert.ok(rows.every(row => !row.includes('\n')))
})

test('no line is wider than the terminal, at any width', () => {
  for (const showing of EVERY) {
    for (const isWorking of [false, true]) {
      for (let columns = 1; columns <= 130; columns++) {
        for (const ms of [0, 4321, 1_798_000_000_000]) {
          for (const line of statusOf(at({ showing, columns, ms, isWorking })).split('\n')) {
            assert.ok(
              [...plain(line)].length <= columns,
              `${showing.scene} at ${columns} columns and ${ms} ms`,
            )
          }
        }
      }
    }
  }
})

test('a narrow terminal cuts the strip, and one too narrow for any of it gets nothing', () => {
  const [sign] = statusOf(at({ columns: 20 })).split('\n')
  const [wire, bulbs] = statusOf(at({ showing: XMAS, columns: 20 })).split('\n')

  assert.equal(plain(sign ?? ''), '  \u257a\u2501 C H A T S U B O')
  assert.equal(plain(wire ?? ''), '\u23ba\u23bb\u23bc\u23bd\u23bc\u23bb'.repeat(3))
  assert.equal(plain(bulbs ?? ''), '   \u25cf     \u25cf     \u25cf')
  assert.equal(statusOf(at({ columns: 11 })), '')
  assert.equal(statusOf(at({ showing: XMAS, columns: 5 })), '')
  assert.equal(statusOf(at({ showing: WINTER, columns: 2 })), '')
})

test('no scene, no line', () => {
  assert.equal(statusOf(at({ showing: NOTHING })), '')
  assert.equal(statusOf(at({ showing: NOTHING, isWorking: true })), '')
  assert.equal(statusOf(at({ showing: { scene: 'off', fall: 'heavy' } })), '')
})

test('while a turn runs, the scene\'s word stands beside the strip', () => {
  const [sign, reflection] = statusOf(at({ isWorking: true })).split('\n')
  const [idle, idleReflection] = statusOf(at({})).split('\n')
  const word = plain(sign ?? '').slice(plain(idle ?? '').length)

  assert.equal(word, '   Bribing the bartender\u2026')
  assert.ok(SCENES.chatsubo.doing.includes('Bribing the bartender'))
  assert.ok((sign ?? '').endsWith('\x1b[0;38;2;135;145;163mBribing the bartender\u2026\x1b[0m'))
  assert.ok((sign ?? '').startsWith((idle ?? '').replace(/\x1b\[0m$/, '')))
  assert.equal(reflection, idleReflection)
})

test('with the words off, a line is the same while a turn runs as between turns', () => {
  for (const scene of NAMES) {
    for (const columns of [30, 80, 200]) {
      const showing = { scene, fall: 'normal', words: 'off' } as const

      assert.equal(statusOf(at({ showing, columns, isWorking: true })), statusOf(at({ showing, columns })), scene)
    }
  }
})

test('a line keeps its word as it redraws, and moves on to the next each half minute', () => {
  const { doing } = SCENES.chatsubo
  const wordAt = (ms: number, conversation = 'one') =>
    plain(statusOf(at({ isWorking: true, ms, conversation })).split('\n')[0] ?? '')
      .slice(41)
      .replace('\u2026', '')
  const first = doing.indexOf(wordAt(0))

  assert.ok(first >= 0)
  assert.equal(wordAt(29_999), doing[first])
  assert.equal(wordAt(30_000), doing[(first + 1) % doing.length])
  assert.equal(wordAt(60_000), doing[(first + 2) % doing.length])
  assert.ok(doing.some((_, index) => wordAt(0, `another ${index}`) !== doing[first]))
})

test('the word keeps its place while the reflection under the sign sways', () => {
  for (let ms = 0; ms < 30_000; ms += 150) {
    const [sign] = statusOf(at({ isWorking: true, ms })).split('\n')

    assert.match(plain(sign ?? '').slice(34), /^OPEN {3}\S/, `at ${ms} ms`)
  }
})

test('beside every scene the word keeps its place, whatever moves', () => {
  for (const { scene, fall } of EVERY) {
    // Inside the half minute that one word stays.
    const places = Array.from({ length: 100 }, (_, frame) => {
      const [line = ''] = statusOf(at({ showing: { scene, fall }, ms: frame * 290, isWorking: true })).split('\n')
      const word = SCENES[scene].doing.find(doing => plain(line).endsWith(`   ${doing}\u2026`))

      return word === undefined ? -1 : [...plain(line)].length - word.length
    })

    assert.ok((places[0] ?? -1) > 0, scene)
    assert.equal(new Set(places).size, 1, `${scene}: ${[...new Set(places)].join(', ')}`)
  }
})

test('a strand or a row of snow gives the word its columns, and stays whole', () => {
  const [wire, bulbs] = statusOf(at({ showing: XMAS, isWorking: true })).split('\n')
  const row = plain(statusOf(at({ showing: WINTER, isWorking: true })))
  const said = /^((?:\u23ba\u23bb\u23bc\u23bd\u23bc\u23bb)+) {3}(.+)\u2026$/.exec(plain(wire ?? ''))
  const snowed = SCENES.winter.doing.find(word => row.endsWith(`   ${word}\u2026`)) ?? ''

  assert.ok(SCENES.xmas.doing.includes(said?.[2] ?? ''))
  assert.equal([...plain(bulbs ?? '')].length, (said?.[1] ?? '').length - 2)
  assert.notEqual(snowed, '')
  assert.match(row.slice(0, -snowed.length - 1), FLAKES)
})

test('where the word would leave too little of the strip, the strip keeps the row', () => {
  for (const showing of EVERY) {
    assert.equal(
      statusOf(at({ showing, columns: 42, isWorking: true })),
      statusOf(at({ showing, columns: 42 })),
    )
  }
})

test('where two cells share a place the higher ink wins, and what has no place is left out', () => {
  const inks = ['#000001', '#000002']
  const lines = painted(
    [
      { x: 1, y: 0, glyph: 'a', ink: 0 },
      { x: 1, y: 0, glyph: 'b', ink: 1, isBold: true },
      { x: 1, y: 0, glyph: 'c', ink: 0 },
      { x: 3, y: 0, glyph: 'd', ink: 1 },
      { x: 4, y: 0, glyph: 'off the edge', ink: 0 },
      { x: -1, y: 0, glyph: 'before it', ink: 0 },
      { x: 0, y: 2, glyph: 'under it', ink: 0 },
      { x: 0, y: -1, glyph: 'over it', ink: 0 },
      { x: 0, y: 0, glyph: 'no such ink', ink: 2 },
    ],
    inks,
    4,
    2,
  )

  assert.deepEqual(lines, [
    ' \x1b[0;1;38;2;0;0;2mb \x1b[0;38;2;0;0;2md\x1b[0m',
    '\x1b[0m',
  ])
})
