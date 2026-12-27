import assert from 'node:assert/strict'
import { test } from 'node:test'

import { statusOf } from '../agy/strip.ts'
import type { Moment } from '../agy/strip.ts'
import { NOTHING } from '../claude-code/hooks/lib/showing.ts'
import { NAMES } from '../claude-code/hooks/scenes.ts'
import { LINE_LIMIT, conversationOf, isWorking, rowOf } from './row.ts'

const CHATSUBO = { scene: 'chatsubo', fall: 'normal' } as const
const XMAS = { scene: 'xmas', fall: 'normal' } as const
const WINTER = { scene: 'winter', fall: 'heavy' } as const

/** What Grok 2.0.25 piped in between turns, and while a command typed after `!` ran. */
const IDLE = {
  schema_version: 1,
  cwd: '/tmp/demo',
  session_id: 'a8e76cb1-e8ba-4d05-96c5-c18c9eaeb833',
  model: { id: 'grok-4.6', display_name: 'Grok 4.6' },
  workspace: { current_dir: '/tmp/demo' },
  version: '2.0.25',
  cost: { total_duration_ms: 10203, total_api_duration_ms: 0 },
  context_window: { context_window_size: 500000, session_input_tokens: 0, session_output_tokens: 0 },
  effort: { level: 'high' },
  trigger: 'refresh_interval',
}
const TURN = {
  ...IDLE,
  prompt_id: '72f04569-a500-4eff-bb14-f461ca88c060',
  turn: { started_at_ms: 1798220023947 },
  trigger: 'state',
}

/** A moment of the chatsubo scene on a dark, idle, 80-column terminal, but for what is given. */
function at(moment: Partial<Moment>): Moment {
  return {
    showing: CHATSUBO,
    columns: 80,
    ms: 0,
    isDark: true,
    isWorking: false,
    conversation: 'one',
    ...moment,
  }
}

/** What a terminal shows of a line: its text, without the colors. */
function plain(text: string): string {
  return text.replace(/\x1b\[[0-9;]*m/g, '')
}

test('a turn is running while the session carries one, and not between turns', () => {
  assert.equal(isWorking(IDLE), false)
  assert.equal(isWorking(TURN), true)
  assert.equal(isWorking({ turn: { started_at_ms: 1 } }), true)
  assert.equal(isWorking({ prompt_id: 'remote-turn-7' }), true)
  for (const session of [{}, { turn: null }, { turn: {} }, { turn: 'soon' }, { prompt_id: '' }, { prompt_id: 7 }]) {
    assert.equal(isWorking(session), false, JSON.stringify(session))
  }
})

test('the word is picked by the turn: the same through one, another for the next', () => {
  // The same turn, run again by the timer.
  const again = { ...TURN, trigger: 'refresh_interval' }

  assert.equal(conversationOf(TURN), `${IDLE.session_id} ${TURN.prompt_id}`)
  assert.equal(conversationOf(TURN), conversationOf(again))
  assert.notEqual(conversationOf(TURN), conversationOf({ ...TURN, prompt_id: 'the next' }))
  assert.equal(conversationOf(IDLE), IDLE.session_id)
  assert.equal(conversationOf({}), '')
  assert.equal(conversationOf({ session_id: 7, prompt_id: null }), '')
})

test('a row that fits is the strip as it is drawn anywhere', () => {
  for (const moment of [
    at({}),
    at({ isWorking: true, ms: 4321 }),
    at({ showing: XMAS, columns: 116 }),
    at({ showing: WINTER, columns: 116, isDark: false, isWorking: true }),
    at({ showing: XMAS, columns: 60, depth: '256' }),
    at({ showing: CHATSUBO, columns: 60, depth: 'none' }),
  ]) {
    assert.equal(rowOf(moment), statusOf(moment))
  }
  const [sign, reflection, ...more] = rowOf(at({})).split('\n')

  assert.equal(plain(sign ?? ''), '  \u257a\u2501 C H A T S U B O \u2501\u2578   B A R   OPEN')
  assert.match(reflection ?? '', /38;2;74;26;66m/)
  assert.deepEqual(more, [])
})

test('no line is longer than Grok keeps, at any width', () => {
  for (const showing of NAMES.flatMap(scene => (['heavy', 'storm'] as const).map(fall => ({ scene, fall })))) {
    for (const isWorking of [false, true]) {
      for (const columns of [1, 39, 80, 116, 150, 151, 199, 236, 316, 500, 1000]) {
        for (const ms of [0, 4321, 1_798_000_000_000]) {
          for (const line of rowOf(at({ showing, columns, ms, isWorking })).split('\n')) {
            const where = `${showing.scene} ${showing.fall} at ${columns} columns and ${ms} ms`

            assert.ok(line.length <= LINE_LIMIT, where)
            assert.ok([...plain(line)].length <= columns, where)
            // Whole to its end: no color is cut in the middle.
            assert.ok(line === '' || line.endsWith('\x1b[0m'), where)
          }
        }
      }
    }
  }
})

test('a strand too long for a line in 24-bit color is drawn in the 256, to its end', () => {
  const moment = at({ showing: XMAS, columns: 196 })
  const row = rowOf(moment)

  const longest = Array.from({ length: 90 }, (_, at) => statusOf({ ...moment, ms: at * 700 }))
    .flatMap(whole => whole.split('\n'))
    .reduce((most, line) => Math.max(most, line.length), 0)

  assert.ok(longest > LINE_LIMIT, `${longest} characters`)
  assert.equal(row, statusOf({ ...moment, depth: '256' }))
  assert.match(row, /\x1b\[0;38;5;\d+m/)
  assert.doesNotMatch(row, /38;2;/)
  assert.equal(plain(row.split('\n')[0] ?? ''), '\u23ba\u23bb\u23bc\u23bd\u23bc\u23bb'.repeat(32))
})

test('one too long for that as well ends early: most of it shows, and all of each bulb', () => {
  const moment = at({ showing: XMAS, columns: 316 })
  const [wire, bulbs] = rowOf(moment).split('\n')
  const whole = plain(statusOf(moment).split('\n')[0] ?? '')

  assert.match(plain(wire ?? ''), /^(?:\u23ba\u23bb\u23bc\u23bd\u23bc\u23bb){30,51}$/)
  assert.match(plain(bulbs ?? ''), /^(?: {3}\u25cf {2})+ {3}\u25cf$/)
  assert.equal([...plain(bulbs ?? '')].length, [...plain(wire ?? '')].length - 2)
  // What shows is the start of the whole strand, not another one.
  assert.ok(whole.startsWith(plain(wire ?? '')))
  assert.ok(whole.length > [...plain(wire ?? '')].length)
})

test('a strip keeps its width and its colors while it twinkles', () => {
  const wide = [
    at({ showing: XMAS, columns: 236 }),
    at({ showing: XMAS, columns: 316, depth: '256' }),
    at({ showing: WINTER, columns: 316 }),
  ]
  for (const moment of wide) {
    // The width and the colors it is drawn in now.
    const now = rowOf(moment)
    const drawn = (['true', '256'] as const)
      .flatMap(depth =>
        Array.from({ length: moment.columns }, (_, less) => ({ ...moment, depth, columns: moment.columns - less })),
      )
      .find(tried => statusOf(tried) === now)

    assert.ok(drawn, `${moment.showing.scene} at ${moment.columns} columns`)
    for (let ms = 1_798_000_000_000; ms < 1_798_000_600_000; ms += 4007) {
      assert.equal(
        rowOf({ ...moment, ms }),
        statusOf({ ...drawn, ms }),
        `${moment.showing.scene} at ${moment.columns} columns and ${ms} ms`,
      )
    }
  }
})

test('the colors a strip is in stay as they are when a turn starts', () => {
  for (const showing of [XMAS, WINTER]) {
    for (let columns = 120; columns <= 280; columns += 3) {
      const [idle = '', working = ''] = [false, true].map(isWorking => rowOf(at({ showing, columns, isWorking })))
      const where = `${showing.scene} ${showing.fall} at ${columns} columns`

      assert.equal(/38;5;/.test(working), /38;5;/.test(idle), where)
      // One or the other, never some of each.
      assert.notEqual(/38;2;/.test(working), /38;5;/.test(working), where)
    }
  }
})

test('the word keeps its place beside a strand that ends early', () => {
  const [wire] = rowOf(at({ showing: XMAS, columns: 316, isWorking: true })).split('\n')

  assert.ok((wire ?? '').length <= LINE_LIMIT)
  assert.match(plain(wire ?? ''), /^[\u23ba\u23bb\u23bc\u23bd]{150,} {3}\S.*\u2026$/)
})

test('with no colors to tell, a strip is as wide as the terminal', () => {
  const moment = at({ showing: XMAS, columns: 316, depth: 'none' })

  assert.equal(rowOf(moment), statusOf(moment))
  assert.equal([...plain(rowOf(moment).split('\n')[0] ?? '')].length, 312)
})

test('no scene, no row, and none where the terminal is too narrow for any of it', () => {
  assert.equal(rowOf(at({ showing: NOTHING })), '')
  assert.equal(rowOf(at({ showing: NOTHING, isWorking: true, columns: 316 })), '')
  assert.equal(rowOf(at({ columns: 11 })), '')
  assert.equal(rowOf(at({ showing: XMAS, columns: 0 })), '')
  assert.equal(rowOf(at({ showing: WINTER, columns: Number.NaN })), '')
})
