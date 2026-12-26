import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { RULES, dueAt, ruling } from '../adapters/claude-code/hooks/lib/auto.ts'
import { asked, describe, resolved, showingOf, toggled } from '../adapters/claude-code/hooks/lib/showing.ts'
import { isSceneName } from '../adapters/claude-code/hooks/scenes.ts'
import { startingAt } from './rig.ts'
import { writeState } from './state.ts'

/** `clint scene auto`: which scene is due, and that each program that reads the kept scene shows that one. */

const REPO = fileURLToPath(new URL('..', import.meta.url))
const config = mkdtempSync(join(tmpdir(), 'clint-auto-'))
process.env.XDG_CONFIG_HOME = config
after(() => rmSync(config, { recursive: true, force: true }))

/** A moment on this computer's own clock. The year is one of 366 days. */
const on = (month: number, day: number, hour = 12, minute = 0) => new Date(2028, month - 1, day, hour, minute)

test('the rules go by the date first, and then by the hour', () => {
  assert.equal(dueAt(on(11, 30, 19, 59)), 'winter')
  assert.equal(dueAt(on(11, 30, 23, 59)), 'chatsubo')
  assert.equal(dueAt(on(12, 1, 0)), 'xmas')
  assert.equal(dueAt(on(12, 31, 23, 59)), 'xmas')
  assert.equal(dueAt(on(1, 6, 23, 59)), 'xmas')
  assert.equal(dueAt(on(1, 7, 0)), 'chatsubo')
  assert.equal(dueAt(on(3, 3, 5, 59)), 'chatsubo')
  assert.equal(dueAt(on(3, 3, 6)), 'winter')
  assert.equal(dueAt(on(3, 3, 19, 59)), 'winter')
  assert.equal(dueAt(on(3, 3, 20)), 'chatsubo')
})

test('there is a scene for every hour of the year, and every rule has its turn', () => {
  const seen = new Set<string>()
  for (const at = on(1, 1, 0); at.getFullYear() === 2028; at.setHours(at.getHours() + 1)) {
    const scene = dueAt(at)
    assert.ok(isSceneName(scene), `${at}: ${scene}`)
    seen.add(scene)
  }

  assert.deepEqual([...seen].sort(), [...new Set(RULES.map(({ scene }) => scene))].sort())
})

test('a rule may have days, hours, both or neither, and where none fits there is no scene', () => {
  const rules = [
    { scene: 'xmas', days: [229, 229], hours: [9, 17] },
    { scene: 'chatsubo', days: [630, 801] },
  ] as const

  assert.equal(dueAt(on(2, 29, 9), rules), 'xmas')
  assert.equal(dueAt(on(2, 29, 17), rules), 'off')
  assert.equal(dueAt(on(3, 1, 9), rules), 'off')
  assert.equal(dueAt(on(6, 30, 0), rules), 'chatsubo')
  assert.equal(dueAt(on(8, 1, 23), rules), 'chatsubo')
  assert.equal(dueAt(on(8, 2, 0), rules), 'off')
  assert.equal(
    ruling(rules),
    'By the date and the hour: xmas from 29 February to 29 February from 9:00 to 17:00, chatsubo from 30 June to 1 August.',
  )
})

test('auto is picked, kept and told as such, and only what shows is the scene that is due', () => {
  const auto = asked('scene auto heavy', showingOf(undefined))

  assert.deepEqual(auto, { scene: 'auto', fall: 'heavy' })
  assert.deepEqual(showingOf(auto), auto)
  assert.equal(describe(showingOf(auto), on(3, 3, 21)), 'Scene: auto, now chatsubo. Fall: heavy.')
  assert.deepEqual(resolved(showingOf(auto), on(3, 3, 21)), { scene: 'chatsubo', fall: 'heavy' })
  assert.deepEqual(resolved(showingOf(auto), on(3, 3, 12)), { scene: 'winter', fall: 'heavy' })
  // A scene that was picked by its name stays, whatever the hour, and a shortcut picks one so.
  assert.deepEqual(resolved({ scene: 'winter', fall: 'light' }, on(12, 24)), { scene: 'winter', fall: 'light' })
  assert.deepEqual(toggled(showingOf(auto), 'chatsubo'), { scene: 'chatsubo', fall: 'heavy' })
})

/** What a program of clint's prints when its clock says it is `at`. */
function said(at: Date, file: string, args: string[], input = ''): string {
  const { stdout, stderr } = spawnSync(process.execPath, [join(REPO, file), ...args], {
    input,
    encoding: 'utf8',
    env: { ...process.env, NODE_OPTIONS: startingAt(at), COLUMNS: '100', COLORTERM: '', NO_COLOR: '1' },
  })
  assert.equal(stderr, '')

  return stdout
}

test('clint scene says the rule, and what it comes to', () => {
  assert.equal(said(on(3, 3, 21), 'cli/clint.ts', ['scene', 'auto', 'light']), 'Scene: auto, now chatsubo. Fall: light.\n')
  assert.match(
    said(on(3, 3, 12), 'cli/clint.ts', ['scene']),
    /^Scene: auto, now winter\. Fall: light\.\nBy the date and the hour: xmas from 1 December to 6 January, chatsubo from 20:00 to 6:00, winter otherwise\.\nUsage: /,
  )
})

test('the status lines and the footer show the scene that is due', () => {
  writeState({ scene: 'auto', fall: 'normal' })
  const footer = `${JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'resources/read', params: { uri: 'ui://clint/footer' } })}\n`
  const lines = [
    ['adapters/agy/statusline.ts', '{}'],
    ['adapters/grok/statusline.ts', '{}'],
    ['adapters/codex/footer.ts', footer],
  ] as const

  for (const [file, input] of lines) {
    assert.match(said(on(3, 3, 21), file, [], input), /C.H.A.T.S.U.B.O/, file)
    assert.match(said(on(12, 24, 21), file, [], input), /\u25cf/, file)
    assert.doesNotMatch(said(on(3, 3, 12), file, [], input), /C.H.A.T.S.U.B.O|\u25cf/, file)
  }
})
