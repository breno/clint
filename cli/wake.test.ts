import assert from 'node:assert/strict'
import { test } from 'node:test'

import { Wake } from './wake.ts'

/** Types these, each so many ms after the one before, with the scene on the whole screen at first. Says what went through. */
function sifted(...typed: [string, number][]): string[] {
  const wake = new Wake()
  let isCovered = true
  let now = 0

  return typed.map(([text, ms]) => {
    now += ms
    const stir = () => {
      const was = isCovered
      isCovered = false

      return was
    }

    return wake.sift(Buffer.from(text, 'latin1'), now, stir).toString('latin1')
  })
}

test('the key that wakes it stays back, and the next goes through', () => {
  for (const key of ['a', '\r', '\x03', '\x1b', '\x1b[A', '\x1b[97;5u', '\x1b[<0;10;5M', '\xe2\x9d\x84']) {
    assert.deepEqual(sifted([key, 0], ['b', 200], ['c', 1]), ['', 'b', 'c'], JSON.stringify(key))
  }
})

test('what the terminal says by itself wakes nothing, and always goes through', () => {
  const reports = ['\x1b[I', '\x1b[O', '\x1b[?997;1n', '\x1b[48;40;120;800;960t', '\x1b]11;rgb:10/10/20\x1b\\', '\x1b[?62;22c', '\x1b[?2026;2$y']
  for (const report of reports) {
    assert.deepEqual(sifted([report, 0], ['a', 100], ['b', 100]), [report, '', 'b'], JSON.stringify(report))
    // With a key, in one piece, and right after it.
    assert.deepEqual(sifted([`${report}a`, 0], [report, 1], ['b', 100]), [report, report, 'b'])
  }
})

test('a paste stays back whole, however it is cut and however long it takes', () => {
  const paste = '\x1b[200~rm -rf\rall of it\r\x1b[201~'
  for (let cut = 1; cut < paste.length; cut++) {
    // Whoever cuts inside the first mark sends the rest at once.
    const wait = cut < 6 ? 1 : 900
    assert.deepEqual(sifted([paste.slice(0, cut), 0], [paste.slice(cut), wait], ['a', 100]), ['', '', 'a'], `cut at ${cut}`)
  }
  // One a terminal does not mark comes in one burst.
  assert.deepEqual(sifted(['one\r', 0], ['two\r', 5], ['three\r', 5], ['a', 100]), ['', '', '', 'a'])
  // And one that comes later is the program's.
  assert.deepEqual(sifted(['a', 0], [paste, 100]), ['', paste])
})

test('a key or a button let go belongs to the press that stayed back', () => {
  assert.deepEqual(sifted(['\x1b[97;1u', 0], ['\x1b[97;1:3u', 90], ['\x1b[98;1u', 90], ['\x1b[98;1:3u', 90]), ['', '', '\x1b[98;1u', '\x1b[98;1:3u'])
  assert.deepEqual(sifted(['\x1b[1;1:1A', 0], ['\x1b[1;1:3A\x1b[98;1u', 90]), ['', '\x1b[98;1u'])
  assert.deepEqual(sifted(['\x1b[<0;5;5M', 0], ['\x1b[<32;6;5M', 90], ['\x1b[<0;6;5m', 90], ['\x1b[<0;6;5M', 90]), ['', '', '', '\x1b[<0;6;5M'])
})

test('with nothing to wake, every byte goes through as it came', () => {
  const wake = new Wake()
  for (const bytes of [Buffer.from('\x1b[200~x\x1b[I'), Buffer.from([0xff, 0xfe, 0x1b]), Buffer.from('\x1b[97;1:3u')]) {
    assert.equal(wake.sift(bytes, 0, () => false), bytes)
  }
})
