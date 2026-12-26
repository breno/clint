import assert from 'node:assert/strict'
import { test } from 'node:test'

import { familyOf, lookOf, usedBetween } from './used.ts'

const BEFORE = `
    1     0  90:00.00  10240
  100     1   0:10.00 102400
  101   100   0:01.50  10240
  102   101   0:00.25   1024
  103   100   0:05.00   1024
  200     1   7:00.00 512000
`
// 103 has ended, 104 has begun, and 200 is another program's.
const AFTER = `
    1     0  90:09.00  10240
  104   102   0:00.50   2048
  100     1   0:11.00 204800
  101   100   0:01.75  10240
  102   101   0:00.25   1024
  200     1   7:30.00 512000
`

test('a time is read as macOS writes it and as Linux does', () => {
  const secondsIn = (time: string) => lookOf(`  7  1 ${time}  0\n`).get(7)?.seconds
  assert.equal(secondsIn('0:01.25'), 1.25)
  assert.equal(secondsIn('182:15.50'), 10_935.5)
  assert.equal(secondsIn('01:02:03'), 3723)
  assert.equal(secondsIn('2-01:00:00'), 176_400)
})

test('a family is a process and all below it, in whatever order they are listed', () => {
  assert.deepEqual(familyOf(lookOf(AFTER), 100).sort(), [100, 101, 102, 104])
  assert.deepEqual(familyOf(lookOf(AFTER), 104), [104])
  assert.deepEqual(familyOf(lookOf(AFTER), 103), [])
})

test('what a family used is what each one used since the first look, and one begun since counts whole', () => {
  const [before, after] = [lookOf(BEFORE), lookOf(AFTER)]
  assert.deepEqual(usedBetween(before, after, familyOf(after, 100)), { seconds: 1 + 0.25 + 0 + 0.5, megabytes: 200 + 10 + 1 + 2 })
  assert.deepEqual(usedBetween(before, after, [100]), { seconds: 1, megabytes: 200 })
})
