import assert from 'node:assert/strict'
import { test } from 'node:test'

import { isDarkTheme } from '../adapters/claude-code/hooks/lib/theme.ts'
import { answersIn, isDarkBy, withoutLate } from './probe.ts'

test('a terminal’s answers say where the cursor is and whether its background is dark', () => {
  const dark = answersIn(Buffer.from('\x1b]11;rgb:1e1e/1e1e/2e2e\x1b\\\x1b[12;1R'))
  assert.deepEqual(dark.at, { row: 11, column: 0 })
  assert.equal(dark.isDark, true)
  assert.equal(dark.typed.length, 0)

  // Some end the color with a bell, and spell it with two digits a part.
  const light = answersIn(Buffer.from('\x1b]11;rgb:ff/fa/f0\x07\x1b[3;40R'))
  assert.deepEqual(light.at, { row: 2, column: 39 })
  assert.equal(light.isDark, false)
})

test('a terminal that does not say its color still says where its cursor is', () => {
  const probed = answersIn(Buffer.from('\x1b[1;1R'))

  assert.deepEqual(probed.at, { row: 0, column: 0 })
  assert.equal(probed.isDark, undefined)
})

test('what was typed meanwhile is kept for the program, byte for byte', () => {
  const typed = Buffer.from('ls \u00e9\r')
  const answers = Buffer.from('\x1b]11;rgb:0000/0000/0000\x07\x1b[5;9R')
  const probed = answersIn(Buffer.concat([typed.subarray(0, 2), answers, typed.subarray(2)]))

  assert.deepEqual(probed.typed, typed)
  assert.deepEqual(probed.at, { row: 4, column: 8 })

  const silent = answersIn(Buffer.from('q'))
  assert.equal(silent.at, undefined)
  assert.deepEqual(silent.typed, Buffer.from('q'))
})

test('an answer that comes late is taken out of what is typed, and the next of its kind is not', () => {
  const [color, cursor] = ['\x1b]11;rgb:1010/1010/2020\x1b\\', '\x1b[12;1R']
  const sifted = (first: string, ...pieces: string[]): string[] => {
    const own = withoutLate(answersIn(Buffer.from(first)))

    return pieces.map(piece => own(Buffer.from(piece, 'latin1')).toString('latin1'))
  }

  // The program's own answers come after, even in one piece with the late ones.
  assert.deepEqual(sifted('', `a${color}b${cursor}c`, color, cursor), ['abc', color, cursor])
  assert.deepEqual(sifted('', color + cursor + color + cursor), [color + cursor])
  assert.deepEqual(sifted('', color, 'x', cursor, color), ['', 'x', '', color])
  // Only what is still owed: the color was in time here, and there the terminal has none to tell.
  assert.deepEqual(sifted(color, cursor + color, cursor), [color, cursor])
  assert.deepEqual(sifted('', cursor, color), ['', color])
  assert.deepEqual(sifted(cursor, cursor, color), [cursor, color])
})

test('whether the terminal was on its other screen is heard, in time or late, and never typed into the program', () => {
  const [there, cursor] = ['\x1b[?1049;1$y', '\x1b[12;1R']
  for (const [state, wasThere] of [[0, false], [1, true], [2, false], [3, true], [4, false]]) {
    const probed = answersIn(Buffer.from(`a\x1b[?1049;${state}$yb${cursor}`))
    assert.equal(probed.wasThere, wasThere)
    assert.equal(probed.typed.toString(), 'ab')
  }
  assert.equal(answersIn(Buffer.from(cursor)).wasThere, undefined)

  const sifted = (first: string, ...pieces: string[]): string[] => {
    const own = withoutLate(answersIn(Buffer.from(first)), true)

    return pieces.map(piece => own(Buffer.from(piece, 'latin1')).toString('latin1'))
  }
  // The program may ask the same, and its answers come after. The color was not asked for this time.
  assert.deepEqual(sifted('', `a${there}b${cursor}c`, there, cursor), ['abc', there, cursor])
  assert.deepEqual(sifted('', cursor, there), ['', there])
  assert.deepEqual(sifted(there, there, cursor), [there, ''])
  assert.deepEqual(sifted('', '\x1b]11;rgb:1/1/1\x07'), ['\x1b]11;rgb:1/1/1\x07'])
  for (let at = 3; at < there.length; at++) {
    assert.deepEqual(sifted('', there.slice(0, at), `${there.slice(at)}x`), ['', 'x'], `cut at ${at}`)
  }
  // Begun the same: nothing of it is lost.
  assert.deepEqual(sifted('', '\x1b[?1', ';2c'), ['', '\x1b[?1;2c'])
})

test('a late answer that comes in pieces is taken out whole, and a key is not held back', () => {
  const own = withoutLate(answersIn(Buffer.alloc(0)))
  const sift = (piece: string): string => own(Buffer.from(piece, 'latin1')).toString('latin1')

  assert.deepEqual(['a\x1b]11;rgb:10', '10/1010/2020\x1b', '\\b'].map(sift), ['a', '', 'b'])
  // Escape, Alt with a bracket, an arrow, F5, the mouse.
  for (const key of ['\x1b', '\x1b[', '\x1b]', '\x1b[A', '\x1b[15~', '\x1b[<0;10;5M']) {
    assert.equal(sift(key), key)
  }
  // Begun like an answer and then something else: nothing of it is lost.
  assert.deepEqual(['\x1b[1', ';5C'].map(sift), ['', '\x1b[1;5C'])
  assert.deepEqual(['\x1b[12;', '1Rq', '\x1b[1'].map(sift), ['', 'q', '\x1b[1'])
})

test('dark or light: what is asked for, then what the terminal said, then what it set, then dark', () => {
  assert.equal(isDarkBy({ CLINT_THEME: 'light' }, true), false)
  assert.equal(isDarkBy({ CLINT_THEME: 'dark' }, false), true)
  assert.equal(isDarkBy({}, false), false)
  assert.equal(isDarkBy({ COLORFGBG: '0;15' }, undefined), false)
  assert.equal(isDarkBy({ COLORFGBG: '15;0' }, undefined), true)
  assert.equal(isDarkBy({ COLORFGBG: '0;default;15' }, true), true)
  assert.equal(isDarkBy({}, undefined), true)
})

test('a Claude Code theme is dark or light by its name, and one that does not say is neither', () => {
  assert.deepEqual(['dark', 'dark-daltonized', 'dark-ansi'].map(isDarkTheme), [true, true, true])
  assert.deepEqual(['light', 'light-daltonized', 'light-ansi'].map(isDarkTheme), [false, false, false])
  assert.deepEqual(['auto', 'custom:light', 'lighthouse', undefined].map(isDarkTheme), [undefined, undefined, undefined, undefined])
})
