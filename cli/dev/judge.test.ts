import assert from 'node:assert/strict'
import { test } from 'node:test'

import { judge, marksOf, ownOf } from './judge.ts'
import { leftOn } from './screen.ts'
import type { Capture, Glass } from './screen.ts'

/** A check is worth what it can catch, so each of these puts one thing wrong on a screen. */

const cell = (glyph: string, over: Partial<Glass> = {}): Glass => ({ glyph, ink: '', ground: '', style: '', width: 1, ...over })
const DROP = cell('\u2577', { ink: '#24405a' })

function capture(row: string, changes: Record<number, Glass> = {}): Capture {
  const cells = [...row].map((glyph, at) => changes[at] ?? cell(glyph))

  return { columns: row.length, rows: 1, cells, cursor: '0,0 normal' }
}

const marks = marksOf({ scene: 'chatsubo', fall: 'heavy' }, 40, 10)
const own = ownOf([capture('hello          ')])

test('a screen the program shows by itself has nothing odd on it', () => {
  assert.equal(judge(own, capture('hello          '), marks).odd.length, 0)
})

test('a changed character, color or attribute is odd, and not the scene’s', () => {
  for (const wrong of [cell('x'), cell('h', { ink: '1' }), cell('h', { ground: '1' }), cell('h', { style: 'b' })]) {
    assert.equal(judge(own, capture('hello          ', { 0: wrong }), marks).strays.length, 1)
  }
})

test('a drop is the scene’s in a blank cell only, and touches what is within two cells', () => {
  const at = (x: number) => judge(own, capture('hello          ', { [x]: DROP }), marks)
  assert.deepEqual([at(2).drops.length, at(2).strays.length], [0, 1])
  assert.deepEqual([at(5).drops.length, at(5).touching.length], [1, 1])
  assert.deepEqual([at(6).drops.length, at(6).touching.length], [1, 1])
  assert.deepEqual([at(7).drops.length, at(7).touching.length], [1, 0])
})

test('a scene’s glyph in another color, or on another ground, is not the scene’s', () => {
  for (const wrong of [{ ...DROP, ink: '1' }, { ...DROP, ground: '1' }]) {
    assert.equal(judge(own, capture('hello          ', { 10: wrong }), marks).strays.length, 1)
  }
})

test('a cell the program changes may hold what it was seen to hold, and no more', () => {
  const spinning = ownOf([capture('| hello        '), capture('/ hello        ')])
  assert.equal(spinning.moving, 1)
  assert.equal(judge(spinning, capture('/ hello        '), marks).odd.length, 0)
  assert.equal(judge(spinning, capture('x hello        '), marks).strays.length, 1)
  assert.equal(judge(spinning, capture('  hello        '), marks).strays.length, 1)
})

test('what a program leaves on in the terminal is told from what it turned off', () => {
  assert.deepEqual(leftOn('\x1b[?1049h\x1b[?1000;1006h\x1b[?2004h\x1b[?25l\x1b[>1u'), [
    '1 keyboard mode(s) pushed',
    'bracketed paste (?2004)',
    'cursor hidden (?25)',
    'mouse (?1000)',
    'mouse (?1006)',
    'other screen (?1049)',
  ])
  assert.deepEqual(leftOn('\x1b[?1049;2004h\x1b[>4;2m\x1b[>1u\x1b[<u\x1b[>4;m\x1b[?2004l\x1b[?1049l'), [])
})
