import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { test } from 'node:test'

import {
  NOTHING,
  asked,
  backdropOf,
  choices,
  describe,
  resolved,
  showingOf,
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
