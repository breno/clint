import assert from 'node:assert/strict'
import { test } from 'node:test'

import { Stream } from './stream.ts'

function streamOf(...pieces: string[]): Stream {
  const stream = new Stream()
  for (const piece of pieces) {
    stream.scan(Buffer.from(piece))
  }

  return stream
}

/** Whether a piece of output, on a fresh stream, can move what is on the screen. */
function moves(text: string): boolean {
  return new Stream().scan(Buffer.from(text))
}

test('it is open between sequences, and closed inside one however it is cut', () => {
  const whole = '\x1b[38;5;208mhi\x1b]0;a title\x07\x1b[2;5H\x1bPq#0;2;0;0;0\x1b\\\x1b_Gi=1;AAAA\x1b\\ok'
  const bytes = Buffer.from(whole)
  for (let cut = 1; cut < bytes.length; cut++) {
    const stream = new Stream()
    stream.scan(bytes.subarray(0, cut))
    // An escape with no final yet, a sequence with none, or a string with no end.
    const unfinished = /\x1b[^a-zA-Z\\\x07]*$|\x1b\[[0-9;?]*$|\x1b[\]P_][^\x07\x1b]*$|\x1b[\]P_][^\x07]*\x1b$/
    const isInside = unfinished.test(whole.slice(0, cut))
    assert.equal(stream.isOpen, !isInside, `cut after ${JSON.stringify(whole.slice(0, cut))}`)

    stream.scan(bytes.subarray(cut))
    assert.equal(stream.isOpen, true)
  }
})

test('it is closed while a character is half written', () => {
  const snow = Buffer.from('\u2744')
  const stream = new Stream()

  stream.scan(snow.subarray(0, 1))
  assert.equal(stream.isOpen, false)
  stream.scan(snow.subarray(1, 2))
  assert.equal(stream.isOpen, false)
  stream.scan(snow.subarray(2))
  assert.equal(stream.isOpen, true)

  // A character cut short by a control is over.
  stream.scan(Buffer.from([0xe2, 0x0d]))
  assert.equal(stream.isOpen, true)
})

test('it is closed inside a synchronized block, in either spelling', () => {
  const stream = streamOf('\x1b[?2026h\x1b[2;2Hframe')
  assert.equal(stream.isOpen, false)
  stream.scan(Buffer.from('\x1b[?2026l'))
  assert.equal(stream.isOpen, true)

  assert.equal(streamOf('\x1bP=1s\x1b\\').isOpen, false)
  assert.equal(streamOf('\x1bP=1s\x1b\\', '\x1bP=2s\x1b\\').isOpen, true)
})

test('what leaves every cell where it is does not count as moving the screen', () => {
  const still = [
    'plain text \u2744',
    '\r\n',
    '\x1b[5;10H',
    '\x1b[1;31m',
    '\x1b[K',
    '\x1b[2K',
    '\x1b[3X',
    '\x1b[2A\x1b[3C',
    '\x1b[3;20r',
    '\x1b[?25l\x1b[?25h',
    '\x1b[?2004h\x1b[?1004h\x1b[?1000h\x1b[?1006h',
    '\x1b[>1u\x1b[<u\x1b[?u',
    '\x1b[c\x1b[6n\x1b[>q',
    '\x1b]0;title\x07\x1b]8;;http://example.com\x1b\\link\x1b]8;;\x1b\\',
    '\x1b]10;?\x1b\\\x1b]11;?\x07',
    '\x1b7\x1b8',
    '\x1b[2 q',
    '\x1b(0\x1b(B',
    '\x1bD\x1bE',
    '\x1b[?2026h\x1b[?2026l',
  ]
  for (const text of still) {
    assert.equal(moves(text), false, JSON.stringify(text))
  }
})

test('what can move what is on the screen, or is not known, counts as moving it', () => {
  const moving = [
    '\x1b[2J',
    '\x1b[J',
    '\x1b[3J',
    '\x1bM',
    '\x1b[L',
    '\x1b[2M',
    '\x1b[S',
    '\x1b[T',
    '\x1b[@',
    '\x1b[P',
    '\x1b[4h',
    '\x1b[?1049h',
    '\x1b[?1049l',
    '\x1b[?47h',
    '\x1b[?3h',
    '\x1bc',
    '\x1b#8',
    '\x1b[8;24;80t',
    '\x1bPq#0;2;0;0;0#0~~\x1b\\',
    '\x1b_Gf=24,s=1,v=1;AAAA\x1b\\',
    '\x1b]1337;File=inline=1:AAAA\x07',
    '\x1b[?1J',
    '\x1b[1;2;3;4;5;6;7;8;9;10;11;12;13;14;15;16;17;18;19;20;21;22;23;24;25;26;27;28;29;30;31;32z',
  ]
  for (const text of moving) {
    assert.equal(moves(text), true, JSON.stringify(text))
  }
})

test('it knows what a drawing must put back: colors, a link, a character set', () => {
  const stream = streamOf('\x1b[1;38;5;208m')
  assert.equal(stream.sgr.replay(), '\x1b[0;1;38;5;208m')

  stream.scan(Buffer.from('\x1b]8;id=1;http://example.com\x1b\\'))
  assert.equal(stream.isLinked, true)
  stream.scan(Buffer.from('\x1b]8;;\x1b\\'))
  assert.equal(stream.isLinked, false)

  assert.equal(stream.isCharsetPlain, true)
  stream.scan(Buffer.from('\x1b(0'))
  assert.equal(stream.isCharsetPlain, false)
  stream.scan(Buffer.from('\x1b(B\x0e'))
  assert.equal(stream.isCharsetPlain, true)
  stream.scan(Buffer.from('\x1b)0\x0e'))
  assert.equal(stream.isCharsetPlain, false)
  stream.scan(Buffer.from('\x0f'))
  assert.equal(stream.isCharsetPlain, true)
})

test('a character set that terminals do not agree on is not taken for the plain one, until the program chooses', () => {
  const isPlain = (text: string) => streamOf(text).isCharsetPlain
  // With the cursor some bring back every set, some the one in use, and some none.
  for (const unsure of [
    '\x1b7\x1b(0\x1b8',
    '\x1b7\x1b(0\x1b8\x0f',
    '\x1b(0\x1b7\x1b(B\x1b8',
    '\x1b)0\x1b7\x0e\x1b8',
    '\x1b)0\x1b7\x0e\x0f\x1b)B\x1b8\x0e',
    // Some keep to the set that came back until the program shifts, though it makes the first one plain.
    '\x1b(0\x1b7\x0e\x1b8\x1b(B',
    '\x1b[?1049h\x1b(0\x1b[?1049l',
    '\x1b[?1048h\x1b(0\x1b[?1048l',
    // To some, choosing UTF-8 also goes back to the first set, and makes it the plain one.
    '\x0e\x1b%G\x1b(0',
    // A set with a longer name, which some do not know; and one character from another.
    '\x1b(%5',
    '\x1b*0\x1bN',
  ]) {
    assert.equal(isPlain(unsure), false, JSON.stringify(unsure))
    assert.equal(isPlain(`${unsure}x\x1b(B\x1b)B\x0f`), true, `${JSON.stringify(unsure)}, then chosen`)
  }
  // What was the same as it was saved is the same on all of them, and so is what no text is printed in.
  for (const sure of ['\x1b7\x1b(0\x1b(B\x1b8', '\x0e\x1b7\x0f\x0e\x1b8', '\x1b[?1049h\x1b(B\x1b)0\x1b[?1049l', '\x1b7\x1b(0\x1b8\x1b[!p']) {
    assert.equal(isPlain(sure), true, JSON.stringify(sure))
  }
})

test('the colors come back with a cursor the program restores', () => {
  const stream = streamOf('\x1b[31m\x1b7\x1b[0;44m')
  assert.equal(stream.sgr.replay(), '\x1b[0;44m')

  stream.scan(Buffer.from('\x1b8'))
  assert.equal(stream.sgr.replay(), '\x1b[0;31m')
  assert.equal(stream.sgr.isSure, true)

  // An underline's style is not saved everywhere, so with one in play nothing is sure.
  stream.scan(Buffer.from('\x1b[4:3m\x1b7\x1b[0m\x1b8'))
  assert.equal(stream.sgr.isSure, false)
  stream.scan(Buffer.from('\x1b[0m'))
  assert.equal(stream.sgr.isSure, true)
})

test('a link open when the cursor was saved, or when it is restored, is taken to be open after', () => {
  const stream = streamOf('\x1b]8;;http://example.com\x1b\\\x1b7\x1b]8;;\x1b\\')
  assert.equal(stream.isLinked, false)

  stream.scan(Buffer.from('\x1b8'))
  assert.equal(stream.isLinked, true)
  assert.equal(stream.sgr.isSure, false)

  stream.scan(Buffer.from('\x1b]8;;\x1b\\\x1b[0m'))
  assert.equal(stream.isLinked, false)
  assert.equal(stream.sgr.isSure, true)
})

test('the cursor’s save slot is the program’s once it uses it, or leaves the main screen through it', () => {
  assert.equal(streamOf('hello\x1b[2;2H').holdsSlot, false)
  assert.equal(streamOf('\x1b7').holdsSlot, true)
  assert.equal(streamOf('\x1b[s').holdsSlot, true)
  assert.equal(streamOf('\x1b[?1048h').holdsSlot, true)
  assert.equal(streamOf('\x1b8').holdsSlot, true)

  const stream = streamOf('\x1b[?1049h')
  assert.equal(stream.holdsSlot, true)
  assert.equal(stream.isAlt, true)
  stream.scan(Buffer.from('\x1b[?1049l'))
  assert.equal(stream.holdsSlot, false)
  assert.equal(stream.isAlt, false)

  // Leaving a screen it never entered that way reads a slot it never wrote.
  assert.equal(streamOf('\x1b[?1049l').holdsSlot, true)
  assert.equal(streamOf('\x1b7', '\x1bc').holdsSlot, false)
})

test('leaving the other screen brings the colors back on some terminals: sure only if that changes nothing', () => {
  const same = streamOf('\x1b[?1049h\x1b[31mred\x1b[0m\x1b[?1049l')
  assert.equal(same.sgr.isSure, true)

  const other = streamOf('\x1b[?1049h\x1b[31mred\x1b[?1049l')
  assert.equal(other.sgr.isSure, false)
  other.scan(Buffer.from('\x1b[m'))
  assert.equal(other.sgr.isSure, true)
})

test('a picture is remembered until the screen is cleared', () => {
  for (const picture of ['\x1bPq#0~\x1b\\', '\x1b_Ga=T;AAAA\x1b\\', '\x1b]1337;File=inline=1:AAAA\x07']) {
    const stream = streamOf(picture)
    assert.equal(stream.hasImages, true, JSON.stringify(picture))
    stream.scan(Buffer.from('\x1b[H\x1b[J'))
    assert.equal(stream.hasImages, true)
    stream.scan(Buffer.from('\x1b[2J'))
    assert.equal(stream.hasImages, false)
  }
})

test('whether the cursor shows is known, but for after a reset or modes brought back', () => {
  const stream = streamOf('\x1b[?25l')
  assert.equal(stream.isCursorShown, false)
  assert.equal(stream.isCursorSure, true)

  stream.scan(Buffer.from('\x1b[?25r'))
  assert.equal(stream.isCursorSure, false)
  stream.scan(Buffer.from('\x1b[?25h'))
  assert.equal(stream.isCursorShown, true)
  assert.equal(stream.isCursorSure, true)

  stream.scan(Buffer.from('\x1bc'))
  assert.equal(stream.isCursorSure, false)
})

test('it says when the program is told of the window’s focus', () => {
  const stream = streamOf('\x1b[?1004h')
  assert.equal(stream.tellsFocus, true)
  stream.scan(Buffer.from('\x1b[?1004l'))
  assert.equal(stream.tellsFocus, false)
})

test('what a program that died left on is turned off', () => {
  const stream = streamOf(
    '\x1b[?1049h\x1b[?25l\x1b[?1000h\x1b[?1006h\x1b[?2004h\x1b[?1004h\x1b[>1u\x1b[>4;2m\x1b=\x1b[31m',
    '\x1b]8;;http://example.com\x1b\\\x1b(0\x1b[?2026h\x1b[5;',
  )
  const undo = stream.leftovers()

  for (const part of [
    '\x18',
    '\x1b[?2026l',
    '\x1b[?1000l',
    '\x1b[?1006l',
    '\x1b[?2004l',
    '\x1b[?1004l',
    '\x1b[<1u',
    '\x1b[>4m',
    '\x1b>',
    '\x1b]8;;\x1b\\',
    '\x1b[0m',
    '\x1b(B',
    '\x1b[?1049l',
    '\x1b[?25h',
  ]) {
    assert.ok(undo.includes(part), `${JSON.stringify(part)} is missing from ${JSON.stringify(undo)}`)
  }
  // The screen is left last but for the cursor, so everything before it lands on the right one.
  assert.ok(undo.indexOf('\x1b[?1049l') > undo.indexOf('\x1b[0m'))

  assert.equal(streamOf('just text\r\n').leftovers(), '\x1b[0m')
})

test('it says whether the last cell printed is still as it was, with nothing but colors and modes since', () => {
  const after = (text: string): boolean => {
    const stream = new Stream()
    stream.scan(Buffer.from(`x${text}`))

    return stream.isJustPrinted
  }

  for (const quiet of ['', '\x1b[39m\x1b[0m\x1b[?2026l', '\x1b[?25l\x1b[?1000;1006h', '\x1b(B\x1b[m', '\x1b]0;title\x07', '\x1b[Ky']) {
    assert.equal(after(quiet), true, JSON.stringify(quiet))
  }
  for (const loud of ['\x1b[K', '\x1b[J', '\x1b[H', '\x1b[C', '\x1b7', '\x1b8', '\x1b[?1049h', '\x1b[?7l', '\x1b[4h', '\x1b#8', '\x1bc', '\r', '\n', '\t', '\b', '\x1b[K\x7f']) {
    assert.equal(after(loud), false, JSON.stringify(loud))
  }
  assert.equal(after('\x1b]8;;http://example.com\x07y\x1b]8;;\x07'), false, 'printed in a link')
})

test('it says when something is on the other screen that cannot be told from an emulator\u2019s cells', () => {
  const alt = '\x1b[?1049h\x1b[H\x1b[2J'
  const isStrange = (text: string) => streamOf(alt, text).hasStrange

  for (const plain of ['text \u2500 \u4e2d \u2705', '\x1b[1;4;31;48;5;24;53mred', '\x1b(0qqq\x1b(B', '\x1b[2;5r\x1b[2L\x1b[3S\x1bM\x1b[r', '\x1b]0;title\x07', '\x1b[?25l\x1b[2 q', '\x1bPzz\x1b\\\x1b[0%m']) {
    assert.equal(isStrange(plain), false, JSON.stringify(plain))
  }
  for (const strange of ['e\u0301', '\u{1fae0}', '\x1b[4:3m', '\x1b[6m', '\x1b[58;5;1m', '\x1b[11m', '\x1b]8;;x:y\x1b\\', '\x1b#6', '\x1b[5i', '\x1b[1"q', '\x1b(Ax', '\x1bN', '\x1b]66;s=2;big\x07', '\x1b[?69h', '\x1b[1;1;2;2$z', '\x1b[7m\x1b[K', '\x1b[4m\n', '\x1b[9m\x1b[2X', '\x1b[41m\x1b[3T', '\x1b[41m\x1bM', '\x1b[41m\x1b[2@']) {
    assert.equal(isStrange(strange), true, JSON.stringify(strange))
    // Cleared, with the cursor sent somewhere and nothing of it still on, it is gone.
    assert.equal(isStrange(`${strange}\x1b]8;;\x1b\\\x1b(B\x1b[0m\x1b[H\x1b[2J`), false, `${JSON.stringify(strange)}, then a clear`)
  }
  assert.equal(isStrange('\u{1fae0}\x1b[2J'), true, 'cleared with the cursor who knows where')
  assert.equal(isStrange('\x1b[4:3m\x1b[H\x1b[2J'), true, 'cleared with the underline still on')
  assert.equal(streamOf('\x1b[?47h').hasStrange, true)
})

test('it counts how many times the program asked for the background color', () => {
  const told = (stream: Stream): number => {
    let times = 0
    while (stream.isColorAsked()) {
      times++
    }

    return times
  }
  assert.equal(told(streamOf('\x1b]11;?\x1b\\', 'text\x1b]11', ';?\x07')), 2)
  // One question may ask for the text's color and the background's.
  assert.equal(told(streamOf('\x1b]10;?;?\x07')), 1)
  // The text's alone, the cursor's, the background set, and a title.
  assert.equal(told(streamOf('\x1b]10;?\x07\x1b]12;?\x07\x1b]11;#102030\x07\x1b]0;11;?\x07')), 0)
})
