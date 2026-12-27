import assert from 'node:assert/strict'
import { mock, test } from 'node:test'

import { isDarkTheme } from '../adapters/claude-code/hooks/lib/theme.ts'
import { CUT_MS, LOST_MS, answersIn, isDarkBy, withoutLate } from './probe.ts'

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

const [COLOR, CURSOR] = ['\x1b]11;rgb:1010/1010/2020\x1b\\', '\x1b[12;1R']

/** Hands in one piece, where this came in time, and says what of it the program gets at once. */
function sifter(first: string, asked = 0, isOfOther = false): (piece: string) => string {
  let got = ''
  const own = withoutLate(answersIn(Buffer.from(first)), bytes => (got += bytes.toString('latin1')), isOfOther, () => asked-- > 0)

  return piece => {
    got = ''
    own(Buffer.from(piece, 'latin1'))

    return got
  }
}

/** What of these pieces the program gets, where this came in time and the program asked for the color so many times. */
function sifted(first: string, pieces: string[], asked = 0, isOfOther = false): string[] {
  return pieces.map(sifter(first, asked, isOfOther))
}

test('an answer that comes late is taken out of what is typed, in whatever order, and the next of its kind is not', () => {
  // The program's own answers come after, even in one piece with the late ones.
  assert.deepEqual(sifted('', [`a${COLOR}b${CURSOR}c`, COLOR, CURSOR]), ['abc', COLOR, CURSOR])
  assert.deepEqual(sifted('', [COLOR + CURSOR + COLOR + CURSOR]), [COLOR + CURSOR])
  assert.deepEqual(sifted('', [COLOR, 'x', CURSOR, COLOR]), ['', 'x', '', COLOR])
  // GNU screen has the cursor's first, and the color's in its own time: in the wait or long after.
  assert.deepEqual(sifted('', [CURSOR, 'x', COLOR, 'y']), ['', 'x', '', 'y'])
  assert.deepEqual(sifted('', [`${CURSOR}a${COLOR}b`, CURSOR, COLOR]), ['ab', CURSOR, COLOR])
  assert.deepEqual(sifted(CURSOR, [CURSOR, `a${COLOR}b`, COLOR]), [CURSOR, 'ab', COLOR])
  // Only what is still owed.
  assert.deepEqual(sifted(COLOR, [CURSOR + COLOR, CURSOR]), [COLOR, CURSOR])
  assert.deepEqual(sifted(COLOR + CURSOR, [CURSOR + COLOR]), [CURSOR + COLOR])
  // Where the window lets the desktop show through, some say how much.
  assert.deepEqual(sifted(CURSOR, ['a\x1b]11;rgba:1010/1010/2020/dddd\x07b']), ['ab'])
})

test('a program that asks for the color hears it once for each time, whether or not the terminal answers the wrapper', () => {
  // The terminal has never answered the wrapper, and answers the program.
  assert.deepEqual(sifted(CURSOR, [`a${COLOR}`], 1), [`a${COLOR}`])
  // It does both, late, and the two say the same: one goes through, and one does not.
  assert.deepEqual(sifted(CURSOR, [COLOR, COLOR, COLOR], 1), [COLOR, '', COLOR])
  assert.deepEqual(sifted(CURSOR, [COLOR + COLOR + COLOR], 2), [COLOR + COLOR])
  assert.deepEqual(sifted('', [COLOR + CURSOR + COLOR + CURSOR], 1), [COLOR + CURSOR])
})

test('whether the terminal was on its other screen is heard, in time or late, and never typed into the program', () => {
  const [there, cursor] = ['\x1b[?1049;1$y', CURSOR]
  for (const [state, wasThere] of [[0, false], [1, true], [2, false], [3, true], [4, false]]) {
    const probed = answersIn(Buffer.from(`a\x1b[?1049;${state}$yb${cursor}`))
    assert.equal(probed.wasThere, wasThere)
    assert.equal(probed.typed.toString(), 'ab')
  }
  assert.equal(answersIn(Buffer.from(cursor)).wasThere, undefined)

  // The program may ask the same, and its answers come after.
  const late = (first: string, ...pieces: string[]) => sifted(COLOR + first, pieces, 0, true)
  assert.deepEqual(late('', `a${there}b${cursor}c`, there, cursor), ['abc', there, cursor])
  assert.deepEqual(late('', cursor, there, there), ['', '', there])
  assert.deepEqual(late(there, there, cursor), [there, ''])
  // The color is owed from the first time of asking, if it has not come by now.
  assert.deepEqual(late('', '\x1b]11;rgb:1/1/1\x07'), ['\x1b]11;rgb:1/1/1\x07'])
  assert.deepEqual(sifted(there + cursor, ['\x1b]11;rgb:1/1/1\x07'], 0, true), [''])
  for (let at = 3; at < there.length; at++) {
    assert.deepEqual(late('', there.slice(0, at), `${there.slice(at)}x`), ['', 'x'], `cut at ${at}`)
  }
  // Begun the same: nothing of it is lost.
  assert.deepEqual(late('', '\x1b[?1', ';2c'), ['', '\x1b[?1;2c'])
})

test('a late answer that comes in pieces is taken out whole, and a key is not held back', () => {
  const sift = sifter('')

  assert.deepEqual(['a\x1b]11;rgb:10', '10/1010/2020\x1b', '\\b'].map(sift), ['a', '', 'b'])
  // Escape, Alt with a bracket, an arrow, F5, the mouse.
  for (const key of ['\x1b', '\x1b[', '\x1b]', '\x1b[A', '\x1b[15~', '\x1b[<0;10;5M']) {
    assert.equal(sift(key), key)
  }
  // Begun like an answer and then something else: nothing of it is lost.
  assert.deepEqual(['\x1b[1', ';5C'].map(sift), ['', '\x1b[1;5C'])
  assert.deepEqual(['\x1b[12;', '1Rq', '\x1b[1'].map(sift), ['', 'q', '\x1b[1'])
  // The cursor's answer is in, and the color's is still to come, in any two pieces.
  for (let at = 3; at < COLOR.length; at++) {
    assert.deepEqual(sifted(CURSOR, [`a${COLOR.slice(0, at)}`, `${COLOR.slice(at)}b`]), ['a', 'b'], `cut at ${at}`)
  }
})

test('keys that look like the start of an answer wait a moment and no longer, on a terminal that never answers', () => {
  mock.timers.enable({ apis: ['setTimeout'] })
  try {
    for (const start of ['\x1b]1', '\x1b[1', '\x1b[?1']) {
      let got = ''
      const own = withoutLate({}, bytes => (got += bytes.toString('latin1')), true)
      own(Buffer.from(start))
      assert.equal(got, '')
      mock.timers.tick(CUT_MS)
      assert.equal(got, start)
      own(Buffer.from('a'))
      assert.equal(got, `${start}a`)
      // An answer that comes after is known all the same.
      own(Buffer.from(`${COLOR}b`))
      assert.equal(got, `${start}ab`)
    }
  } finally {
    mock.timers.reset()
  }
  // What no answer begins with does not wait at all.
  for (const keys of ['\x1b]12', '\x1b]1x', '\x1b]11;?', '\x1b[?2', '\x1b[1;2;3', '\x1b[12345']) {
    assert.deepEqual(sifted('', [keys]), [keys])
  }
})

test('an answer that stops halfway on a slow line is still taken out, and a paste that never ends does not let one through', () => {
  mock.timers.enable({ apis: ['setTimeout'] })
  try {
    for (const [color, cursor] of [[COLOR, ''], ['', CURSOR]] as const) {
      const answer = color || cursor
      let got = ''
      const own = withoutLate({}, bytes => (got += bytes.toString('latin1')))
      own(Buffer.from(answer.slice(0, 5)))
      mock.timers.tick(LOST_MS - 1)
      own(Buffer.from(`${answer.slice(5)}a`))
      assert.equal(got, 'a')
    }

    let got = ''
    const own = withoutLate({}, bytes => (got += bytes.toString('latin1')))
    own(Buffer.from('\x1b[200~text'))
    mock.timers.tick(LOST_MS)
    own(Buffer.from(`x${COLOR}y`))
    assert.equal(got, '\x1b[200~textxy')
  } finally {
    mock.timers.reset()
  }
})

test('what is pasted reaches the program whole, though it says what a terminal would answer', () => {
  const paste = `\x1b[200~a ${COLOR} b${CURSOR}\x1b]1\x1b[201~`
  assert.deepEqual(sifted('', [`x${paste}y`]), [`x${paste}y`])
  for (let at = 1; at < paste.length; at++) {
    assert.equal(sifted('', [paste.slice(0, at), paste.slice(at), ' ']).join(''), `${paste} `, `cut at ${at}`)
  }
  assert.equal(sifted(CURSOR, [...paste]).join(''), paste)
  // Around it an answer is still taken out.
  assert.deepEqual(sifted(CURSOR, [`x${paste}`, `${COLOR}y`]), [`x${paste}`, 'y'])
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
