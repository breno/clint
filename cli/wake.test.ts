import assert from 'node:assert/strict'
import { test } from 'node:test'

import { QUIET_MS, STALL_MS, Wake } from './wake.ts'

/** What is typed, and how many ms after the one before; `given back` is the program's own output doing that. */
type Typed = [string, number]
const GIVEN_BACK = 'given back'

/** Types these with the scene on the whole screen at first. Says what went through. */
function sifted(typed: Typed[], asked = 0): string[] {
  let isCovered = true
  let now = 0
  const give = () => {
    if (isCovered) {
      isCovered = false
      wake.hold(now)
    }
  }
  const wake = new Wake({ isCovered: () => isCovered, stir: give, isAnswer: () => asked-- > 0 })

  return typed.map(([text, ms]) => {
    now += ms
    if (text === GIVEN_BACK) {
      give()

      return ''
    }

    return wake.sift(Buffer.from(text, 'latin1'), now).toString('latin1')
  })
}

const none = (typed: Typed[]) => typed.map(() => '')

test('the wait outlasts a second tap, and the time before a held key repeats', () => {
  assert.ok(QUIET_MS >= 500)
})

test('nothing typed reaches the program until the keyboard has been still for a second', () => {
  for (const key of ['a', '\r', '\x03', '\x1b', '\x1b[A', '\x1b[97;5u', '\x1b[<0;10;5M', '\xe2\x9d\x84', '\x1b[1;2R']) {
    // Each of these comes less than a second after the one before, though all of them take longer.
    const held: Typed[] = [[key, 0], [key, 60], ['\r', 150], [key, 500], ['b', 999]]
    assert.deepEqual(sifted([...held, ['c', 1000], ['d', 1]]), [...none(held), 'c', 'd'], JSON.stringify(key))
  }
})

test('a no and Enter after it both stay back, and so does Enter held down', () => {
  assert.deepEqual(sifted([['n', 0], ['\r', 200]]), ['', ''])
  const repeats = Array.from({ length: 60 }, (_, at): Typed => ['\r', at === 1 ? 500 : 33])
  assert.deepEqual(sifted(repeats), none(repeats))
  const marked = Array.from({ length: 60 }, (_, at): Typed => [at === 0 ? '\x1b[13;1:1u' : '\x1b[13;1:2u', at === 1 ? 500 : 33])
  assert.deepEqual(sifted([...marked, ['\x1b[13;1:3u', 30], ['a', 1000]]), [...none(marked), '', 'a'])
})

test('it is the same after the program’s own output gave the screen back', () => {
  assert.deepEqual(sifted([[GIVEN_BACK, 0], ['\r', 30], ['\r', 990], ['a', 1000]]), ['', '', '', 'a'])
  assert.deepEqual(sifted([[GIVEN_BACK, 0], ['a', 1000]]), ['', 'a'])
})

test('what the terminal says by itself wakes nothing, and always goes through', () => {
  const reports = [
    ...['\x1b[I', '\x1b[O', '\x1b[?997;1n', '\x1b[0n', '\x1b[48;40;120;800;960t', '\x1b]11;rgb:10/10/20\x1b\\', '\x1b[?62;22c'],
    ...['\x1b[>1;10;0c', '\x1b[?2026;2$y', '\x1b[4;2$y', '\x1b[?7u', '\x1bP>|term 1\x1b\\'],
    // What kitty answers a program that steers it.
    '\x1bP@kitty-cmd{"ok":true}\x1b\\',
  ]
  for (const report of reports) {
    const name = JSON.stringify(report)
    assert.deepEqual(sifted([[report, 0], ['a', 100], [report, 1], ['b', 100], ['c', 1000]]), [report, '', report, '', 'c'], name)
    assert.deepEqual(sifted([[`${report}a${report}`, 0], [report, 1], ['b', 100]]), [report + report, report, ''], name)
    // In two pieces, right after a key: whole all the same.
    for (let at = 1; at < report.length; at++) {
      const halves: Typed[] = [['a', 0], [report.slice(0, at), 100], [report.slice(at), 100], ['b', 100]]
      assert.deepEqual(sifted(halves), ['', '', report, ''], `${name} cut at ${at}`)
    }
  }
  // It does not make the wait longer either.
  assert.deepEqual(sifted([['a', 0], ['\x1b[I', 900], ['b', 100]]), ['', '\x1b[I', 'b'])
  assert.deepEqual(sifted([['\x1b', 0], ['\x1b[I', 900], ['b', 100]]), ['', '\x1b[I', 'b'])
})

test('where the cursor is goes through to a program that asked, and F3 with Shift does not', () => {
  assert.deepEqual(sifted([[GIVEN_BACK, 0], ['\x1b[1;2R', 5], ['\x1b[1;2R', 5]], 1), ['', '\x1b[1;2R', ''])
})

test('a paste stays back whole, however it is cut and however long it takes', () => {
  const paste = '\x1b[200~rm -rf\rall of it\r\x1b[201~'
  for (let at = 1; at < paste.length; at++) {
    // Once its first mark is whole, any time may pass.
    const wait = at < 6 ? 900 : STALL_MS - 1
    const halves: Typed[] = [[paste.slice(0, at), 0], [paste.slice(at), wait], ['a', 100], ['b', 1000]]
    assert.deepEqual(sifted(halves), ['', '', '', 'b'], `cut at ${at}`)
  }
  // One a terminal does not mark, in pieces.
  assert.deepEqual(sifted([['one\r', 0], ['two\r', 80], ['three\r', 300]]), ['', '', ''])
  // And one that comes later is the program's.
  assert.deepEqual(sifted([['a', 0], [paste, 1000]]), ['', paste])
})

test('typed keys that spell an answer are kept back like any other', () => {
  const apart = (text: string): Typed[] => [...text].map((key, at) => [key, at === 0 ? 0 : 150])
  for (const text of ['\x1b]0;yes\r\x07', '\x1b]0;yes\x07', '\x1bP1$r0m\x1b\\', '\x1b_Gi=1;OK\x1b\\', '\x1b[?1;2c', '\x1b[0n', '\x1b[I']) {
    assert.deepEqual(sifted([['a', 0], ...apart(text), ['b', 1000]]).join(''), 'b', JSON.stringify(text))
  }
  // With Alt the first two are one key. And no answer holds an Enter, or nothing at all, in whatever pieces it comes.
  for (const pieces of [['\x1b]', '\x07'], ['\x1b]', '0', 'k', '\x07'], ['\x1bP', '\x1b\\'], ['\x1b]0;yes\r\x07'], ['\x1b]0;yes', '\r\x07']]) {
    const typed = pieces.map((piece): Typed => [piece, 100])
    assert.deepEqual(sifted(typed), none(typed), JSON.stringify(pieces))
  }
})

test('an answer cut in two by a slow line is not a key: it wakes nothing, and the wait is no longer for it', () => {
  for (const [first, rest] of [['\x1b[?99', '7;1n'], ['\x1b]11;rgb:10', '/10/20\x1b\\'], ['\x1b[48;40', ';120;800;960t']] as const) {
    const whole = first + rest
    // Were it woken, what comes after would be kept back for a second, and the scene would be gone.
    let isCovered = true
    const wake = new Wake({ isCovered: () => isCovered, stir: () => (isCovered = false), isAnswer: () => false })
    assert.deepEqual([first, rest].map((piece, at) => wake.sift(Buffer.from(piece, 'latin1'), at * 2000).toString('latin1')), ['', whole])
    assert.equal(isCovered, true, JSON.stringify(first))

    assert.deepEqual(sifted([['a', 0], [first, 900], [rest, 50], ['b', 50]]), ['', '', whole, 'b'])
    // The second is over between the two, or the program's output gives the screen back there.
    assert.deepEqual(sifted([['a', 0], [first, 900], [rest, 200], ['b', 1]]), ['', '', whole, 'b'])
    assert.deepEqual(sifted([[first, 0], [GIVEN_BACK, 5], [rest, 5], ['b', 100]]), ['', '', whole, ''])
  }
  // Begun the same and then a key after all: it wakes, and stays back whole.
  assert.deepEqual(sifted([['\x1b[1;', 0], ['5C', 80], ['a', 900], ['b', 1000]]), ['', '', '', 'b'])
})

test('a paste whose end never comes does not keep the keyboard for good, and its tail stays back', () => {
  const stalled: Typed[] = [['\x1b[200~rm -rf\r', 0], ['x\r', STALL_MS - 1]]
  assert.deepEqual(sifted([...stalled, ['\x03', STALL_MS], ['\x03', 1000]]), ['', '', '', '\x03'])
  // The rest of it after all, in pieces: the first is still kept, and each makes the wait longer.
  const tail: Typed[] = [['more\r', STALL_MS + 5000], ['and more\r', 900], ['\x1b[201~', 900], ['a', 900]]
  assert.deepEqual(sifted([...stalled, ...tail, ['b', 1000]]), [...none([...stalled, ...tail]), 'b'])
})

test('a key or a button let go belongs to the press that stayed back, however long it was held', () => {
  assert.deepEqual(sifted([['\x1b[97;1u', 0], ['\x1b[97;1:3u', 2000], ['\x1b[98;1u', 90], ['\x1b[98;1:3u', 90]]), ['', '', '\x1b[98;1u', '\x1b[98;1:3u'])
  assert.deepEqual(sifted([['\x1b[1;1:1A', 0], ['\x1b[1;1:3A\x1b[98;1u', 2000]]), ['', '\x1b[98;1u'])
  assert.deepEqual(
    sifted([['\x1b[<0;5;5M', 0], ['\x1b[<32;6;5M', 2000], ['\x1b[<0;6;5m', 90], ['\x1b[<0;6;5M', 90]]),
    ['', '', '', '\x1b[<0;6;5M'],
  )
})

test('where the scene never had the whole screen, every byte goes through as it came', () => {
  const wake = new Wake({ isCovered: () => false, stir: () => {}, isAnswer: () => false })
  for (const typed of ['\x1b[200~x\x1b[I', '\xff\xfe\x1b', '\x1b[97;1:3u', '\x1b[1;2R', '\x1b[I', '\x1b[', '?1c', '\r', '\r']) {
    assert.equal(wake.sift(Buffer.from(typed, 'latin1'), 0).toString('latin1'), typed)
  }
})
