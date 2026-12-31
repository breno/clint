import assert from 'node:assert/strict'
import { test } from 'node:test'

import { picture, terminalOf, type } from './rig.ts'
import { Shadow } from './shadow.ts'

const HOME = { row: 0, column: 0 }

/** A screen of 20 by 6 that started empty, with this written on it. */
function shadowOf(text: string): Shadow {
  const shadow = new Shadow(20, 6, HOME)
  shadow.write(Buffer.from(text))

  return shadow
}

/** The screen as the painter is given it: `.` where a fall may land, `#` where it may not. */
function open(shadow: Shadow, avoidsCursor = false): string[] {
  const { width, height, buffers } = shadow.sheet(avoidsCursor)

  return Array.from({ length: height }, (_, y) =>
    Array.from({ length: width }, (_, x) => (buffers.char[y * width + x] === 32 ? '.' : '#')).join(''),
  )
}

test('a cell is open where nothing is written, and says what it stands on', () => {
  const shadow = shadowOf('ab \x1b[44m  \x1b[0m\x1b[2;1H\x1b[48;5;24m\x1b[K\x1b[3;1H\x1b[48;2;1;2;3m \x1b[0m')

  assert.equal(shadow.blankAt(0, 0), undefined)
  assert.deepEqual(shadow.blankAt(2, 0), { bg: '49', pen: '49', isErased: false })
  assert.deepEqual(shadow.blankAt(3, 0), { bg: '44', pen: '44', isErased: false })
  assert.deepEqual(shadow.blankAt(9, 0), { bg: '49', pen: '49', isErased: true })
  assert.deepEqual(shadow.blankAt(5, 1), { bg: '48;5;24', pen: '48;5;24', isErased: true })
  assert.deepEqual(shadow.blankAt(0, 2), { bg: '48;2;1;2;3', pen: '48;2;1;2;3', isErased: false })
  assert.equal(open(shadow)[0], '##..................')
})

test('a space written in a color and a weight is open, and says how to write it again', () => {
  const shadow = shadowOf('\x1b[1;3;31m \x1b[0;2;94;44m \x1b[0;38;5;208m \x1b[0;38;2;1;2;3;48;5;24m \x1b[0m')

  assert.equal(shadow.blankAt(0, 0)?.pen, '1;3;31;49')
  assert.equal(shadow.blankAt(1, 0)?.pen, '2;94;44')
  assert.equal(shadow.blankAt(2, 0)?.pen, '38;5;208;49')
  assert.equal(shadow.blankAt(3, 0)?.pen, '38;2;1;2;3;48;5;24')
  assert.equal(shadow.blankAt(3, 0)?.bg, '48;5;24')
})

test('a blank that shows something of its own is not open: a line through it, inverse, half a wide character', () => {
  const shadow = shadowOf('\x1b[4m \x1b[0m\x1b[7m \x1b[0m\x1b[9m \x1b[0m\x1b[53m \x1b[0m \u4e2d')

  assert.equal(open(shadow)[0], '####.##.............')
})

test('the cell under a showing cursor is kept clear', () => {
  const shadow = shadowOf('\x1b[3;5H')

  assert.equal(open(shadow, true)[2], '....#...............')
  assert.equal(open(shadow, false)[2], '....................')
})

test('what was on the terminal above where the program started is not known, and what is below is', () => {
  const shadow = new Shadow(20, 6, { row: 2, column: 0 })
  assert.deepEqual(shadow.strangeRows(), [0, 1])
  assert.equal(shadow.blankAt(5, 1), undefined)
  assert.deepEqual(shadow.blankAt(5, 2), { bg: '49', pen: '49', isErased: true })

  // Started in the middle of a row, after a prompt with no line end: that row is not known either.
  assert.deepEqual(new Shadow(20, 6, { row: 2, column: 7 }).strangeRows(), [0, 1, 2])
})

test('rows not known come to be known as the program clears them, or scrolls them away', () => {
  const shadow = new Shadow(20, 6, { row: 3, column: 0 })
  assert.deepEqual(shadow.strangeRows(), [0, 1, 2])

  shadow.write(Buffer.from('\x1b[2;1H\x1b[2K'))
  assert.deepEqual(shadow.strangeRows(), [0, 2])

  // Four lines from the last row: the screen scrolls three times.
  assert.equal(shadow.write(Buffer.from('\x1b[6;1Hone\r\ntwo\r\nthree\r\nfour')), true)
  assert.deepEqual(shadow.strangeRows(), [])

  const cleared = new Shadow(20, 6, { row: 3, column: 0 })
  cleared.write(Buffer.from('\x1b[H\x1b[J'))
  assert.deepEqual(cleared.strangeRows(), [])
})

test('rows keep what is known of them as a region scrolls, either way', () => {
  const shadow = new Shadow(20, 6, { row: 2, column: 0 })

  // Codex, inline: a region over the top rows, and a line scrolled in from above.
  shadow.write(Buffer.from('\x1b[1;4r\x1b[1;1H\x1bM'))
  assert.deepEqual(shadow.strangeRows(), [1, 2])

  shadow.write(Buffer.from('\x1b[4;1H\n'))
  assert.deepEqual(shadow.strangeRows(), [0, 1])
  shadow.write(Buffer.from('\x1b[2S'))
  assert.deepEqual(shadow.strangeRows(), [])
})

test('with no word of where the cursor is, nothing is known until it is placed and the screen cleared', () => {
  const blind = new Shadow(20, 6)
  blind.write(Buffer.from('hello\r\n'))
  assert.equal(blind.isCursorKnown, false)
  assert.deepEqual(blind.strangeRows(), [0, 1, 2, 3, 4, 5])

  blind.write(Buffer.from('\x1b[2J'))
  assert.deepEqual(blind.strangeRows(), [0, 1, 2, 3, 4, 5])
  blind.write(Buffer.from('\x1b[H'))
  assert.equal(blind.isCursorKnown, true)
  assert.deepEqual(blind.strangeRows(), [])

  const other = new Shadow(20, 6)
  other.write(Buffer.from('\x1b[H\x1b[2J'))
  assert.deepEqual(other.strangeRows(), [])
})

test('a resize loses everything, on both screens, until the program clears', () => {
  const shadow = shadowOf('\x1b[?1049h\x1b[H\x1b[2Jtext')
  assert.deepEqual(shadow.strangeRows(), [])

  shadow.resize(30, 8)
  assert.equal(shadow.columns, 30)
  assert.equal(shadow.isCursorKnown, false)
  assert.equal(shadow.strangeRows().length, 8)

  shadow.write(Buffer.from('\x1b[H\x1b[2J'))
  assert.deepEqual(shadow.strangeRows(), [])
  shadow.write(Buffer.from('\x1b[?1049l'))
  assert.equal(shadow.strangeRows().length, 8)
})

test('the other screen starts empty and known, and the main one is as it was on the way back', () => {
  const shadow = new Shadow(20, 6, { row: 2, column: 0 })
  shadow.write(Buffer.from('main'))

  assert.equal(shadow.write(Buffer.from('\x1b[?1049h')), true)
  assert.equal(shadow.isAlt, true)
  assert.deepEqual(shadow.strangeRows(), [])
  shadow.write(Buffer.from('\x1b[H\x1b[2Jfull screen\r\n\r\n\r\n\r\n\r\n\r\n\r\n'))

  shadow.write(Buffer.from('\x1b[?1049l'))
  assert.equal(shadow.isAlt, false)
  assert.deepEqual(shadow.strangeRows(), [0, 1])
  assert.equal(shadow.text()[2], 'main')
  assert.deepEqual(shadow.cursor, { x: 4, y: 2 })
})

test('a cursor restored after rows have left the screen, or never saved, is nowhere known', () => {
  const kept = shadowOf('\x1b7\x1b[5;5H\x1b8')
  assert.equal(kept.isCursorKnown, true)

  const scrolled = shadowOf('\x1b7\x1b[6;1H\n\n')
  assert.equal(scrolled.write(Buffer.from('\x1b8')), true)
  assert.equal(scrolled.isCursorKnown, false)

  const never = shadowOf('text')
  assert.equal(never.write(Buffer.from('\x1b[u')), true)
  assert.equal(never.isCursorKnown, false)
})

test('a cursor saved in a place nobody knows is no better known when it comes back', () => {
  // Restored with none saved, it is anywhere, and there it is saved. Then it is sent to a place, which is known.
  const nowhere = '\x1b[u'
  const ways = {
    'by itself': `${nowhere}\x1b7\x1b[4;4H\x1b8`,
    'by its mode': `${nowhere}\x1b[?1048h\x1b[4;4H\x1b[?1048l`,
    'on the other screen': `${nowhere}\x1b[?1049h\x1b7\x1b[4;4H\x1b8`,
    'on the way to the other screen': `${nowhere}\x1b[?1049h\x1b[4;4H\x1b[?1049l`,
  }
  for (const [what, said] of Object.entries(ways)) {
    assert.equal(shadowOf(said).isCursorKnown, false, what)
  }
  assert.equal(shadowOf(`${nowhere}\x1b[4;4H\x1b7\x1b[H\x1b8`).isCursorKnown, true)
})

test('nor is one that terminals put in different places, or that a resize may have moved', () => {
  // A soft reset forgets what was saved, or does not. The way to the other screen, taken on it, saves the cursor again, or does not.
  assert.equal(shadowOf('\x1b[4;4H\x1b7\x1b[!p\x1b[H\x1b8').isCursorKnown, false)
  assert.equal(shadowOf('\x1b[4;4H\x1b[?1049h\x1b[2;2H\x1b[?1049h\x1b[?1049l').isCursorKnown, false)

  const resized = shadowOf('\x1b[4;4H\x1b7')
  resized.resize(12, 6)
  resized.write(Buffer.from('\x1b[H\x1b[J'))
  assert.equal(resized.isCursorKnown, true)
  resized.write(Buffer.from('\x1b8'))
  assert.equal(resized.isCursorKnown, false)
})

test('it says when a wrap is owed, or a mode bends where things land', () => {
  const shadow = shadowOf('x'.repeat(20))
  assert.equal(shadow.owesWrap, true)
  shadow.write(Buffer.from('\r'))
  assert.equal(shadow.owesWrap, false)
  assert.equal(shadow.isSettled, true)

  shadow.write(Buffer.from('\x1b[4h'))
  assert.equal(shadow.isSettled, false)
  shadow.write(Buffer.from('\x1b[4l\x1b[?6h'))
  assert.equal(shadow.isSettled, false)
  shadow.write(Buffer.from('\x1b[?6l'))
  assert.equal(shadow.isSettled, true)
})

test('it says how to print the last cell of a row again, where it can be just the same', () => {
  const last = (cell: string) => shadowOf(`${'x'.repeat(19)}${cell}`).lastCell

  assert.equal(last('x'), '\x1b[0;49mx')
  assert.equal(last('\x1b[48;2;1;2;3m \x1b[0m'), '\x1b[0;48;2;1;2;3m ')
  assert.equal(last('\x1b[1;7;9;53;31m\u256f'), '\x1b[0;7;9;53;1;31;49m\u256f')
  assert.equal(last('\x1b[4mx'), undefined)
  assert.equal(last('e\u0301'), undefined)
  assert.equal(shadowOf(`${'x'.repeat(18)}\u4e2d`).lastCell, undefined)
  // Written over the end of a wide character, with no wrap to go by.
  assert.equal(shadowOf(`\x1b[?7l${'x'.repeat(18)}\u4e2dx`).lastCell, undefined)
})

test('the one erase the emulator falls over on is done all the same', () => {
  const full = `\x1b[44m${'x'.repeat(5 * 20)}\x1b[6;1H${'x'.repeat(19)}`
  for (const erase of ['\x1b[1J', '\x1b[?1J']) {
    for (const last of ['\x1b[6;20H', 'x']) {
      const shadow = shadowOf(`${full}${last}\x1b[41m`)
      const { cursor } = shadow

      assert.doesNotThrow(() => shadow.write(Buffer.from(erase)))
      assert.deepEqual(shadow.text(), Array(6).fill(''))
      assert.deepEqual(shadow.cursor, cursor)
      for (const [x, y] of [[0, 0], [19, 0], [7, 3], [0, 5], [19, 5]] as const) {
        assert.equal(shadow.blankAt(x, y)?.bg, '41', `${JSON.stringify(last + erase)}: ${x},${y}`)
      }
    }
  }
})

test('what a terminal may have done otherwise leaves a doubt, until the screen is cleared', () => {
  const row = 'x'.repeat(20)
  for (const doubt of [`${row}\x1b[K`, `${row}\x1b[2X`, `${row}\x1b7`]) {
    assert.equal(shadowOf(doubt).hasDoubt, true, JSON.stringify(doubt))
    assert.equal(shadowOf(doubt).isWhole, false)
    assert.equal(shadowOf(`${doubt}\x1b[2J`).hasDoubt, false)
  }
  assert.equal(shadowOf(`${row}\r\x1b[K`).hasDoubt, false)
})

test('what it says to write makes the screen again, on one that was erased', () => {
  const said = '\x1b[1;4;7;9;53;38;2;1;2;3;48;5;4mone\x1b[0m  \u4e2d\u6587 \u2705\x1b[3;4H\x1b[41m\x1b[K\x1b[0;2;5;95mlast\x1b[6;20H\x1b[32m\u2500\x1b[H'
  const [first, again] = [terminalOf(20, 6), terminalOf(20, 6)]
  type(first, said)
  type(again, `${shadowOf(said).repaint()}\x1b[H`)
  assert.deepEqual(picture(again), picture(first))

  for (const not of ['e\u0301', 'x'.repeat(21), '\x1b[31m\u4e2d\x1b[2Dx']) {
    assert.equal(shadowOf(not).repaint(), undefined, JSON.stringify(not))
  }
})

test('F3 with Shift held is not taken for where the cursor is, unless it may be there', () => {
  const [key, there] = ['\x1b[1;2R', '\x1b[4;9R']
  const heard = (said: string, ...reports: string[]): boolean[] => {
    const shadow = shadowOf(said)

    return reports.map(report => shadow.isAnswer(report))
  }

  assert.deepEqual(heard('', key, there), [false, false])
  assert.deepEqual(heard('\x1b[4;9H\x1b[6n', key, there, there), [false, true, false])
  // Where it was as the program asked, not where it has gone since.
  assert.deepEqual(heard('\x1b[1;2H\x1b[6n\x1b[4;9H\x1b[6n', key, key, there), [true, false, true])
  // The row in the answer is another in origin mode, and unknown after a cursor that nobody saved is restored.
  assert.deepEqual(heard('\x1b[4;8r\x1b[?6h\x1b[1;2H\x1b[6n', key), [true])
  assert.deepEqual(heard('\x1b[4;9H\x1b[u\x1b[6n', key), [true])
})

test('written again, what follows a character terminals give different widths is sent to its place', () => {
  for (const wide of ['1\ufe0f\u20e3', '\u26a0\ufe0f']) {
    const shadow = new Shadow(40, 4, { row: 0, column: 0 })
    shadow.write(Buffer.from(`${wide} abc`))
    const text = shadow.repaint(false) ?? ''
    assert.ok(text.split(wide)[1]?.startsWith('\x1b[1;'), JSON.stringify(text))
  }
})

test('a full row keeps the cursor past its end as the window grows', () => {
  const shadow = new Shadow(20, 6, { row: 0, column: 0 })
  shadow.write(Buffer.from('x'.repeat(20)))
  shadow.resize(30, 6)
  assert.deepEqual([shadow.cursor.x, shadow.cursor.y], [20, 0])
})

test('after any number of resizes it still has every row of the window, and each only once', () => {
  // Left to itself, the emulator comes to have too few rows as it folds and joins them, and throws at a line feed.
  let state = 7
  const roll = (below: number): number => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0

    return Math.floor((state / 4294967296) * below)
  }
  for (let run = 0; run < 30; run++) {
    const shadow = new Shadow(80, 24, { row: 0, column: 0 })
    for (let step = 0; step < 30; step++) {
      for (let line = roll(12); line > 0; line--) {
        shadow.write(Buffer.from(`${'w'.repeat(roll(2) * roll(200))}\r\n`))
      }
      shadow.write(Buffer.from(`box ${step}$ `))
      const [columns, rows] = [20 + roll(80), 5 + roll(30)]
      shadow.resize(columns, rows)
      // As a shell does when it hears of it.
      shadow.write(Buffer.from(`\r\x1b[Kbox ${step}$ `))
      const where = `run ${run}, step ${step}, ${columns} by ${rows}`
      assert.equal(shadow.text()[shadow.cursor.y], `box ${step}$ `, where)
      assert.equal(shadow.text().filter(row => row === `box ${step}$ `).length, 1, where)
    }
  }
})

test('of the rows a larger window brings back, only those sure to be here too are not counted as foreign', () => {
  const lines = (count: number) => Array.from({ length: count }, (_, row) => `line ${row}\r\n`).join('')
  const grown = (said: string, sizes: number[] = [20]) => {
    const shadow = new Shadow(40, 12, { row: 0, column: 0 })
    shadow.write(Buffer.from(said))
    let foreign: number | undefined

    return sizes.map(rows => (foreign = shadow.resize(40, rows, foreign)))
  }
  assert.deepEqual(grown(lines(30)), [0])
  assert.deepEqual(grown(lines(14)), [5], 'three rows are here')
  // tmux and GNU screen keep a row that leaves any region, and GNU screen the screen when it is erased from the top.
  assert.deepEqual(grown(`${lines(30)}\x1b[2;12r\x1b[12;1H${'\n'.repeat(5)}\x1b[r\x1b[12;1H`), [8])
  assert.deepEqual(grown(`${lines(30)}\x1b[1;5r\x1b[5;1H${'\n'.repeat(5)}\x1b[r\x1b[12;1H`), [8])
  for (const clear of ['\x1b[H\x1b[J', '\x1b[H\x1b[2J', '\x1b[3J']) {
    assert.deepEqual(grown(`${lines(30)}${clear}\x1b[12;1H`), [8], JSON.stringify(clear))
  }
  assert.deepEqual(grown(`${lines(30)}\x1b[3S\x1b[12;1H`), [8])
  // With rows of its own scrollback on its screen, what goes up next in the terminal is not what goes up here.
  assert.deepEqual(grown('hello\r\n', [20, 10, 16]), [8, 8, 14])
})
