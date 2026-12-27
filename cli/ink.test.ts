import assert from 'node:assert/strict'
import { test } from 'node:test'

import { depthBy, nearest, penOf } from './ink.ts'

test('the environment says how the terminal takes color', () => {
  assert.equal(depthBy({ COLORTERM: 'truecolor' }), 'true')
  assert.equal(depthBy({ COLORTERM: '24bit' }), 'true')
  assert.equal(depthBy({}), '256')
  assert.equal(depthBy({ COLORTERM: 'yes' }), '256')
  // Set to anything, `NO_COLOR` wins; set to nothing, it is not set.
  assert.equal(depthBy({ NO_COLOR: '1', COLORTERM: 'truecolor' }), 'none')
  assert.equal(depthBy({ NO_COLOR: '', COLORTERM: 'truecolor' }), 'true')
  // GNU screen hands on what the terminal around it says, and takes only the 256 itself.
  assert.equal(depthBy({ STY: '1234.pts-0.box', TERM: 'screen', COLORTERM: 'truecolor' }), '256')
})

test('an ink is told in 24 bits, as the nearest of the 256, or not at all', () => {
  assert.equal(penOf('#ff4fd8', 'true'), '38;2;255;79;216')
  assert.equal(penOf('#ff4fd8', '256'), `38;5;${nearest(255, 79, 216)}`)
  assert.equal(penOf('#ff4fd8', 'none'), '')
})

test('the nearest of the 256 is a color of the cube, or a gray where that is closer', () => {
  assert.equal(nearest(255, 0, 0), 196)
  assert.equal(nearest(0, 0, 0), 16)
  assert.equal(nearest(255, 255, 255), 231)
  assert.equal(nearest(128, 128, 128), 244)
  assert.equal(nearest(135, 145, 163), 103)
})
