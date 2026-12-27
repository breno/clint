import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

import { NAMES } from '../claude-code/hooks/scenes.ts'
import {
  HINT,
  NOTHING,
  asked,
  backdropOf,
  choices,
  chosen,
  describe,
  firstOf,
  keptPath,
  resolved,
  showingOf,
  starting,
  stripOf,
  stripRowsOf,
} from './scene'

const DROP = /[\u2575\u2577\u2502]/
const FLAKE = /['\u00b7.*\u2745\u2746\u273b]/

test('/clint takes a scene, a fall, or both, with or without the word scene', () => {
  const now = { scene: 'xmas', fall: 'light' } as const

  assert.deepEqual(asked('scene chatsubo', now), { scene: 'chatsubo', fall: 'light' })
  assert.deepEqual(asked('chatsubo heavy', now), { scene: 'chatsubo', fall: 'heavy' })
  assert.deepEqual(asked('scene heavy', now), { scene: 'xmas', fall: 'heavy' })
  assert.deepEqual(asked('scene off', now), { scene: 'off', fall: 'light' })
  assert.deepEqual(asked('/clint scene winter normal', now), { scene: 'winter', fall: 'normal' })
})

test('/clint with no words asks, and with words that name nothing says how it is used', () => {
  assert.equal(asked(undefined, NOTHING), 'ask')
  assert.equal(asked('  ', NOTHING), 'ask')
  assert.equal(asked('scene', NOTHING), 'ask')
  assert.equal(asked('scene tokyo', NOTHING), 'usage')
  assert.equal(asked('scene xmas heavy light', NOTHING), 'usage')
})

test('next is the scene after the one showing, round the end, and the first where none shows', () => {
  const [first, second] = NAMES
  const last = NAMES.at(-1) ?? 'xmas'

  assert.deepEqual(asked('next', { scene: first ?? 'xmas', fall: 'heavy' }), { scene: second, fall: 'heavy' })
  assert.deepEqual(asked('scene next light', { scene: last, fall: 'heavy' }), { scene: first, fall: 'light' })
  assert.deepEqual(asked('/clint next', NOTHING), { scene: first, fall: 'normal' })
  // Under auto it is the one after the scene that is due, and auto is over.
  const due = resolved({ scene: 'auto', fall: 'normal' }, new Date(2028, 2, 3, 12)).scene
  assert.equal(due, 'winter')
  assert.deepEqual(asked('next', { scene: 'auto', fall: 'normal' }, new Date(2028, 2, 3, 12)), {
    scene: NAMES[NAMES.findIndex(name => name === due) + 1],
    fall: 'normal',
  })
  // It stands where a scene's name does, so not beside one.
  assert.equal(asked('next xmas', NOTHING), 'usage')
  assert.equal(asked('next next', NOTHING), 'usage')
})

test('every choice the picker offers is a word /clint takes', () => {
  for (const { value } of choices()) {
    assert.notEqual(asked(value, NOTHING), 'usage', value)
    assert.notEqual(asked(value, NOTHING), 'ask', value)
  }
})

test('auto is offered and kept as such, and what is drawn is the scene that is due', () => {
  const kept = asked('auto', NOTHING)

  assert.ok(choices().some(({ value }) => value === 'auto'))
  assert.deepEqual(kept, { scene: 'auto', fall: 'normal' })
  assert.deepEqual(resolved(showingOf(kept), new Date(2028, 11, 24, 12)), { scene: 'xmas', fall: 'normal' })
  assert.deepEqual(resolved(showingOf(kept), new Date(2028, 2, 3, 22)), { scene: 'chatsubo', fall: 'normal' })
})

test('OpenCode has no word of a scene\'s to turn off, so it does not take words', () => {
  assert.equal(asked('words off', NOTHING), 'usage')
  assert.ok(!choices().some(({ value }) => value.startsWith('words')))
})

test('what was kept reads back as a scene, and anything else as none', () => {
  assert.deepEqual(showingOf({ scene: 'winter', fall: 'heavy' }), { scene: 'winter', fall: 'heavy' })
  assert.deepEqual(showingOf({ scene: 'tokyo', fall: 3 }), NOTHING)
  assert.deepEqual(showingOf(undefined), NOTHING)
  assert.deepEqual(showingOf('xmas'), NOTHING)
})

test('/clint is the only command the plugin adds, to OpenCode 1 and to 2', () => {
  // Read as text: what the entry draws with does not load under every Node that runs these.
  const entry = readFileSync(new URL('./tui.tsx', import.meta.url), 'utf8')
  const slashes = [...entry.matchAll(/\bslash(?:Name)?:.*/g)].map(([line]) => line)

  assert.deepEqual(slashes, ["slashName: 'clint',", "slash: { name: 'clint', arguments: true as const },"])
})

test('a choice of the list is what shows while the list is on it, and what Enter keeps', () => {
  const now = { scene: 'xmas', fall: 'light' } as const

  assert.deepEqual(chosen('chatsubo', now), { scene: 'chatsubo', fall: 'light' })
  assert.deepEqual(chosen('heavy', now), { scene: 'xmas', fall: 'heavy' })
  assert.deepEqual(chosen('off', now), { scene: 'off', fall: 'light' })
  // A list closed with no pick, and a value that is no word of /clint's.
  assert.equal(chosen(undefined, now), undefined)
  assert.equal(chosen('tokyo', now), undefined)
  assert.equal(chosen(3, now), undefined)
  for (const { value } of choices()) {
    assert.notEqual(chosen(value, now), undefined, value)
  }
})

test('OpenCode 1 shows each choice as the list reaches it, and puts back what was showing when it closes', () => {
  // Read as text, as above. OpenCode 2's list cannot say which choice it is on.
  const entry = readFileSync(new URL('./tui.tsx', import.meta.url), 'utf8')

  assert.equal(entry.match(/\bonMove=/g)?.length, 1)
  assert.match(entry, /onMove=\{choice => tryOut\(chosen\(choice\.value, picked\(\)\)\)\}/)
  assert.match(entry, /\(\) => tryOut\(\),\n\s*\)\n/)
  assert.match(entry, /showing: \(\) => resolved\(tried \?\? picked\(\), new Date\(\)\)/)
})

test('the scene the clint command keeps is read from its file, and is none where the file holds none', () => {
  assert.equal(keptPath({ HOME: '/home/me' }), '/home/me/.config/clint/state.json')
  assert.equal(keptPath({ HOME: '/home/me', XDG_CONFIG_HOME: '/elsewhere' }), '/elsewhere/clint/state.json')
  assert.equal(keptPath({ HOME: '/home/me', XDG_CONFIG_HOME: '' }), '/home/me/.config/clint/state.json')
  assert.equal(keptPath({}), undefined)

  // The scene and the fall, and nothing else that is kept there.
  assert.deepEqual(firstOf('{"scene":"chatsubo","fall":"heavy","words":"off","idle":5}\n'), { scene: 'chatsubo', fall: 'heavy' })
  assert.deepEqual(firstOf('{"scene":"auto"}'), { scene: 'auto', fall: 'normal' })
  for (const none of ['{"scene":"off","fall":"heavy"}', '{"scene":"tokyo"}', '{}', 'null', '', '{"scene":']) {
    assert.equal(firstOf(none), undefined, none)
  }
})

test('a plugin that never kept a scene starts with the command’s, once, and failing that says once how to pick one', () => {
  const first = { scene: 'swamp', fall: 'light' } as const
  let reads = 0
  const read = (kept?: typeof first) => () => {
    reads += 1

    return kept
  }

  assert.deepEqual(starting({ isPicked: false, isHinted: false }, read(first)), first)
  // The hint was said in a session before, and then a scene was picked with the command.
  assert.deepEqual(starting({ isPicked: false, isHinted: true }, read(first)), first)
  assert.equal(starting({ isPicked: false, isHinted: false }, read()), 'hint')
  assert.equal(starting({ isPicked: false, isHinted: true }, read()), undefined)
  assert.equal(reads, 4)

  // With a scene of its own, none included, the command's file is not read at all.
  assert.equal(starting({ isPicked: true, isHinted: false }, read(first)), undefined)
  assert.equal(starting({ isPicked: true, isHinted: true }, read()), undefined)
  assert.equal(reads, 4)
})

test('the hint names the one command, and holds nothing that could read as a flake', () => {
  assert.equal(HINT, 'Pick a scene: /clint')
  assert.doesNotMatch(HINT, FLAKE)
})

test('what is showing is said in one line', () => {
  assert.equal(describe({ scene: 'chatsubo', fall: 'normal' }), 'Scene: chatsubo. Fall: normal.')
  assert.equal(describe(NOTHING), 'Scene: off.')
})

test('chatsubo rains in its own colors, xmas snows in the theme\'s', () => {
  const rain = backdropOf({ scene: 'chatsubo', fall: 'normal' }, 120, 40, 4000, true)
  const snow = backdropOf({ scene: 'xmas', fall: 'normal' }, 120, 40, 4000, true)
  const day = backdropOf({ scene: 'xmas', fall: 'normal' }, 120, 40, 4000, false)

  assert.ok(rain.cells.length > 50)
  assert.ok(rain.cells.some(({ glyph }) => DROP.test(glyph)))
  assert.ok(snow.cells.length > 20)
  assert.ok(snow.cells.every(({ glyph }) => FLAKE.test(glyph)))
  assert.ok(rain.cells.every(({ ink }) => rain.inks[ink] !== undefined))
  assert.ok(snow.cells.every(({ ink }) => snow.inks[ink] !== undefined))
  assert.notDeepEqual(snow.inks, day.inks)
})

test('a heavier fall has more in it, and a scene moves between frames', () => {
  const light = backdropOf({ scene: 'winter', fall: 'light' }, 120, 40, 0, true)
  const heavy = backdropOf({ scene: 'winter', fall: 'heavy' }, 120, 40, 0, true)
  const later = backdropOf({ scene: 'winter', fall: 'heavy' }, 120, 40, 2000, true)

  assert.ok(heavy.cells.length > light.cells.length * 2)
  assert.notDeepEqual(heavy.cells, later.cells)
})

test('xmas and chatsubo hold two rows for a strip, winter and no scene none', () => {
  assert.equal(stripRowsOf('xmas'), 2)
  assert.equal(stripRowsOf('chatsubo'), 2)
  assert.equal(stripRowsOf('winter'), 0)
  assert.equal(stripRowsOf('off'), 0)

  const sign = stripOf('chatsubo', 80, 0)
  const text = sign.cells
    .filter(({ y }) => y === 0)
    .sort((a, b) => a.x - b.x)
    .map(({ glyph }) => glyph)
    .join('')
  assert.equal(text, '\u257a\u2501CHATSUBO\u2501\u2578BAROPEN')
  assert.ok(sign.cells.every(({ ink, y }) => sign.inks[ink] !== undefined && y < 2))

  const strand = stripOf('xmas', 80, 0)
  assert.equal(strand.cells.filter(({ glyph }) => glyph === '\u25cf').length, 13)
  assert.deepEqual(stripOf('winter', 80, 0).cells, [])
})
