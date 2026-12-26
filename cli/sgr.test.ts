import assert from 'node:assert/strict'
import { test } from 'node:test'

import { picture, terminalOf, type } from './rig.ts'
import { Sgr } from './sgr.ts'

/** What a terminal shows for a letter printed after these sequences. */
function shown(...sequences: string[]): string {
  const terminal = terminalOf(4, 1)
  type(terminal, `${sequences.join('')}X`)

  return picture(terminal)[0] ?? ''
}

const CASES = [
  '1',
  '1;2;3;4;7;9',
  '31;42',
  '91;102',
  '38;5;208;48;5;24',
  '38;2;10;20;30;48;2;200;210;220',
  '38:2::10:20:30',
  '4:3;58;5;196',
  '1;31;22',
  '3;4;23;24',
  '7;27;9;29',
  '31;39;44;49',
  '1;4;38;5;9;0;2',
  '',
  '53;55;5;25',
]

test('what is replayed sets a terminal as the sequences themselves did', () => {
  for (const words of CASES) {
    const sgr = new Sgr()
    sgr.apply(words)

    // Something else drawn in between, as a drop is, then the replay.
    const after = shown(`\x1b[${words}m`, '\x1b[0;7;35;46m', sgr.replay())
    const said = `after ${JSON.stringify(words)}, replayed as ${JSON.stringify(sgr.replay())}`
    assert.equal(after, shown(`\x1b[${words}m`), said)
    assert.equal(sgr.isSure, true, words)
  }
})

test('sequences that come one after another add up', () => {
  const sgr = new Sgr()
  sgr.apply('1;31')
  sgr.apply('44')
  sgr.apply('22;4')

  assert.equal(shown(sgr.replay()), shown('\x1b[1;31m', '\x1b[44m', '\x1b[22;4m'))

  sgr.apply('0')
  assert.equal(sgr.replay(), '\x1b[0m')
})

test('a word it does not know leaves it unsure, until everything is reset', () => {
  const sgr = new Sgr()
  sgr.apply('1;60')
  assert.equal(sgr.isSure, false)

  sgr.apply('31')
  assert.equal(sgr.isSure, false)

  sgr.apply('0;32')
  assert.equal(sgr.isSure, true)
  assert.equal(sgr.replay(), '\x1b[0;32m')
})

test('a copy goes its own way', () => {
  const sgr = new Sgr()
  sgr.apply('1')
  const twin = sgr.copy()
  sgr.apply('4:3')

  assert.equal(twin.replay(), '\x1b[0;1m')
  assert.equal(twin.hasUnderline, false)
  assert.equal(sgr.hasUnderline, true)
})

test('no sequence it replays has more than sixteen numbers, and one is enough where they fit', () => {
  const all = '1;2;3;5;7;8;9;53;4:3;38;2;1;2;3;48;2;4;5;6;58:2::7:8:9'
  const sgr = new Sgr()
  sgr.apply(all)
  const replayed = sgr.replay()
  const sizes = [...replayed.matchAll(/\x1b\[([\d;:]*)m/g)].map(([, words]) => (words ?? '').split(/[;:]/).length)

  assert.ok(sizes.length > 1 && sizes.every(size => size <= 16), `${JSON.stringify(replayed)}: ${sizes}`)
  assert.equal(shown('\x1b[0;7;35;46m', replayed), shown(`\x1b[${all}m`))

  const few = new Sgr()
  few.apply('1;2;3;4;5;38;2;1;2;3;48;5;4;7;9;53')
  assert.equal(few.replay(), '\x1b[0;1;2;3;4;5;38;2;1;2;3;48;5;4;7;9m\x1b[53m')
  few.apply('55')
  assert.equal(few.replay(), '\x1b[0;1;2;3;4;5;38;2;1;2;3;48;5;4;7;9m')
})
