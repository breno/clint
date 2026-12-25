import assert from 'node:assert/strict'
import { test } from 'node:test'

import type { Cell } from '../claude-code/hooks/lib/cells'
import { groundOf, paintFall, paintStrip } from './paint'
import type { Frame } from './paint'

const GROUND = [10, 20, 30, 255] as const
const PANEL = [90, 90, 90, 255] as const

type Painted = { x: number; y: number; char: string; fg: string; attributes: number }

/** A frame of these rows. A `#` is a blank cell of a panel: it stands on another background. */
function frameOf(rows: string[]): Frame<string> & { painted: Painted[] } {
  const width = rows[0]?.length ?? 0
  const height = rows.length
  const char = new Uint32Array(width * height)
  const bg = new Uint16Array(width * height * 4)
  rows.forEach((row, y) => {
    for (let x = 0; x < width; x++) {
      const letter = row.charAt(x)
      char[y * width + x] = letter === '#' ? 32 : letter.charCodeAt(0)
      bg.set(letter === '#' ? PANEL : GROUND, (y * width + x) * 4)
    }
  })
  const painted: Painted[] = []

  return {
    width,
    height,
    buffers: { char, bg },
    painted,
    setCellWithAlphaBlending(x, y, glyph, fg, _bg, attributes = 0) {
      painted.push({ x, y, char: glyph, fg, attributes })
    },
  }
}

function flake(x: number, y: number, ink = 0): Cell {
  return { x, y, glyph: '*', ink }
}

const INKS = ['far', 'mid', 'near']

test('a fall lands in open cells and keeps two blanks from anything written', () => {
  const frame = frameOf([
    'word            ',
    '                ',
  ])
  const everywhere = Array.from({ length: 16 }, (_, x) => [flake(x, 0), flake(x, 1)]).flat()

  paintFall(frame, everywhere, INKS, 'clear')

  const first = frame.painted.filter(({ y }) => y === 0).map(({ x }) => x)
  assert.deepEqual(first, [6, 7, 8, 9, 10, 11, 12, 13, 14, 15])
  assert.equal(frame.painted.filter(({ y }) => y === 1).length, 16)
})

test('a fall never lands between two words', () => {
  const frame = frameOf(['one two    three'])

  paintFall(frame, Array.from({ length: 16 }, (_, x) => flake(x, 0)), INKS, 'clear')

  assert.deepEqual(frame.painted.map(({ x }) => x), [])
})

test('a fall leaves a panel alone, blank as it is', () => {
  const frame = frameOf([
    '                    ',
    '      ########      ',
    '                    ',
    '                    ',
  ])
  const everywhere = Array.from({ length: 20 }, (_, x) => flake(x, 1))

  paintFall(frame, everywhere, INKS, 'clear')

  assert.deepEqual(groundOf(frame), GROUND)
  assert.deepEqual(
    frame.painted.map(({ x }) => x),
    [0, 1, 2, 3, 4, 5, 14, 15, 16, 17, 18, 19],
  )
})

test('where two cells share a place the higher ink wins, and it is painted once', () => {
  const frame = frameOf(['          '])

  const count = paintFall(
    frame,
    [flake(4, 0, 0), { x: 4, y: 0, glyph: '|', ink: 2 }, flake(4, 0, 1)],
    INKS,
    'clear',
  )

  assert.equal(count, 1)
  assert.deepEqual(frame.painted, [{ x: 4, y: 0, char: '|', fg: 'near', attributes: 0 }])
})

test('a fall past the edge of the frame, or in an ink the scene has not, is dropped', () => {
  const frame = frameOf(['      ', '      '])

  paintFall(
    frame,
    [flake(-1, 0), flake(6, 0), flake(2, -1), flake(2, 2), flake(3, 1, 7)],
    INKS,
    'clear',
  )

  assert.deepEqual(frame.painted, [])
})

test('a strip is painted from its corner, in bold where asked, and no wider than its rows', () => {
  const frame = frameOf(['            ', 'text here   ', '            '])
  const cells: Cell[] = [
    { x: 0, y: 0, glyph: 'C', ink: 1, isBold: true },
    { x: 3, y: 0, glyph: 'H', ink: 1, isBold: true },
    { x: 1, y: 1, glyph: 'c', ink: 2 },
    { x: 4, y: 0, glyph: 'X', ink: 1 },
  ]

  const count = paintStrip(frame, cells, INKS, 'clear', {
    left: 2,
    top: 1,
    width: 4,
    bold: 1,
  })

  assert.equal(count, 3)
  assert.deepEqual(frame.painted, [
    { x: 2, y: 1, char: 'C', fg: 'mid', attributes: 1 },
    { x: 5, y: 1, char: 'H', fg: 'mid', attributes: 1 },
    { x: 3, y: 2, char: 'c', fg: 'near', attributes: 0 },
  ])
})

test('a strip at the foot of the frame loses the rows that do not fit', () => {
  const frame = frameOf(['      ', '      '])

  paintStrip(
    frame,
    [flake(1, 0, 1), flake(1, 1, 1)],
    INKS,
    'clear',
    { left: 0, top: 1, width: 6, bold: 1 },
  )

  assert.deepEqual(frame.painted.map(({ x, y }) => [x, y]), [[1, 1]])
})
