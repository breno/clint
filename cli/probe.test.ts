import assert from 'node:assert/strict'
import { test } from 'node:test'

import { answersIn, isDarkBy } from './probe.ts'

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

test('dark or light: what is asked for, then what the terminal said, then what it set, then dark', () => {
  assert.equal(isDarkBy({ CLINT_THEME: 'light' }, true), false)
  assert.equal(isDarkBy({ CLINT_THEME: 'dark' }, false), true)
  assert.equal(isDarkBy({}, false), false)
  assert.equal(isDarkBy({ COLORFGBG: '0;15' }, undefined), false)
  assert.equal(isDarkBy({ COLORFGBG: '15;0' }, undefined), true)
  assert.equal(isDarkBy({ COLORFGBG: '0;default;15' }, true), true)
  assert.equal(isDarkBy({}, undefined), true)
})
