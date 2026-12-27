import assert from 'node:assert/strict'
import { test } from 'node:test'

import { statusOf } from '../adapters/agy/strip.ts'
import type { Cell } from '../adapters/claude-code/hooks/lib/cells.ts'
import { FRAME_MS, backdropOf, paced, stripOf, stripRowsOf } from '../adapters/claude-code/hooks/lib/showing.ts'
import { EASE_MS, eased, lifted } from '../adapters/claude-code/hooks/lib/work.ts'
import { FALLS, NAMES, SCENES } from '../adapters/claude-code/hooks/scenes.ts'
import { widthOf } from './width.ts'

/**
 * What every scene keeps to, whichever it is. These name no scene: they run
 * over the list in `scenes.ts`, so a new one is held to them the moment it is
 * listed. What a scene of its own draws is tested beside its adapter.
 */

const COLUMNS = 120
const ROWS = 40
const SIZES = [[COLUMNS, ROWS], [80, 24], [1, 1]] as const
const TIMES = [0, 4000, 250_000]
const COLOR = /^#[0-9a-f]{6}$/i
/** Words that already mean something after `clint scene`, or as a command of their own. */
const TAKEN = ['auto', 'off', 'on', 'scene', 'words', 'clint', 'help', ...FALLS]

/** The cells that land in a window of this size: whoever draws leaves the rest out. */
function inside(cells: readonly Cell[], columns: number, rows: number): Cell[] {
  return cells.filter(({ x, y }) => x >= 0 && x < columns && y >= 0 && y < rows)
}

/** Fails on a cell that is not at a whole place, is not one letter, or names an ink there is no color for. */
function sound(cells: readonly Cell[], inks: readonly string[], of: string): void {
  for (const ink of inks) {
    assert.match(ink, COLOR, `${of}: an ink is a color as #rrggbb`)
  }
  for (const cell of cells) {
    const where = `${of}: ${JSON.stringify(cell)}`
    assert.ok(Number.isInteger(cell.x) && Number.isInteger(cell.y), `${where} is not at a whole column and row`)
    assert.ok([...cell.glyph].length === 1 && cell.glyph.trim() !== '', `${where} is not one letter`)
    assert.equal(widthOf(cell.glyph.codePointAt(0) ?? 0), 1, `${where} is not one column wide on every terminal`)
    assert.ok(Number.isInteger(cell.ink) && cell.ink >= 0 && cell.ink < inks.length, `${where} has no color for its ink`)
  }
}

test('every scene has a name a person can type, and says what it is', () => {
  assert.ok(NAMES.length > 0)
  for (const name of NAMES) {
    const { about, aboutDrawings, doing, done } = SCENES[name]

    assert.match(name, /^[a-z][a-z0-9-]*$/, `${name}: lowercase letters, digits and dashes`)
    assert.ok(!TAKEN.includes(name), `${name} already means something else`)
    for (const line of [about, aboutDrawings, ...doing, ...done]) {
      assert.ok(line.trim() !== '' && line === line.trim() && !line.includes('\n'), `${name}: ${JSON.stringify(line)}`)
    }
    // Each is said in the middle of a sentence.
    for (const line of [about, aboutDrawings]) {
      assert.ok(!line.endsWith('.'), `${name}: ${JSON.stringify(line)} ends on a full stop`)
    }
  }
})

test('every fall but a storm is a share of the window, and a heavier one is thicker', () => {
  for (const name of NAMES) {
    const { amounts, backdrop } = SCENES[name]
    const counts = FALLS.map(fall => backdrop.count(COLUMNS, ROWS, amounts[fall]))
    const seen = FALLS.map(fall => inside(backdropOf({ scene: name, fall }, COLUMNS, ROWS, 4000, true).cells, COLUMNS, ROWS).length)

    assert.ok(0 < amounts.light && amounts.light <= amounts.normal && amounts.normal <= amounts.heavy && amounts.heavy <= 1, name)
    assert.ok(amounts.heavy < amounts.storm, `${name}: a storm of ${amounts.storm}, heavy ${amounts.heavy}`)
    assert.ok(counts.every(count => Number.isInteger(count) && count >= 0), `${name}: ${counts.join(', ')}`)
    assert.ok((seen[0] ?? 0) > 0, `${name}: a light fall shows nothing`)
    assert.ok((seen[2] ?? 0) > (seen[0] ?? 0), `${name}: heavy shows ${seen[2]} cells, light ${seen[0]}`)
    assert.ok((seen[3] ?? 0) > (seen[2] ?? 0), `${name}: a storm shows ${seen[3]} cells, heavy ${seen[2]}`)
  }
})

test('a turn adds to every backdrop, and leaves what fell where it was', () => {
  for (const name of NAMES) {
    for (const fall of FALLS) {
      for (const ms of TIMES) {
        const [calm, half, busy] = [0, 0.5, 1].map(lift => backdropOf({ scene: name, fall }, COLUMNS, ROWS, ms, true, lift).cells.map(cell => JSON.stringify(cell)))
        assert.ok(calm && half && busy)
        const where = `${name} ${fall} at ${ms}`

        assert.ok(calm.length < half.length && half.length < busy.length, `${where}: ${calm.length}, ${half.length}, ${busy.length} cells`)
        assert.deepEqual(calm.filter(cell => !half.includes(cell)), [], `${where}: a piece moved as others joined it`)
        assert.deepEqual(half.filter(cell => !busy.includes(cell)), [], `${where}: a piece moved as others joined it`)
      }
    }
  }
})

test('a turn lifts a fall over a couple of seconds, lets it down as slowly, and takes only a storm past the whole', () => {
  let lift = 0
  const seen = [lift]
  for (const isWorking of [true, false]) {
    for (let ms = 0; ms < EASE_MS + 5 * FRAME_MS; ms += FRAME_MS) {
      lift = eased(lift, isWorking, FRAME_MS)
      seen.push(lift)
    }
  }
  const steps = seen.map((at, index) => Math.abs(at - (seen[index - 1] ?? at)))

  assert.equal(Math.max(...seen), 1)
  assert.equal(seen.at(-1), 0)
  assert.ok(Math.max(...steps) < 0.05, 'nothing comes or goes at once')
  assert.equal(lifted(0.5, 0), 0.5)
  assert.equal(lifted(0.5, 1), 0.8)
  assert.equal(lifted(0.9, 1), 1)
  assert.equal(lifted(5, 0), 5)
  assert.equal(lifted(5, 1), 8)
})

test('a storm moves faster than the other falls, which keep one pace', () => {
  assert.deepEqual(FALLS.filter(fall => paced(1000, fall) !== 1000), ['storm'])
  assert.ok(paced(1000, 'storm') > 1000)
})

test('every backdrop draws whole cells in colors it has, the same each time, and moves', () => {
  for (const name of NAMES) {
    const { backdrop } = SCENES[name]

    assert.equal((backdrop.lightInks ?? backdrop.inks).length, backdrop.inks.length, `${name}: an ink for each, in a light theme too`)
    assert.equal((backdrop.themeInks ?? backdrop.inks).length, backdrop.inks.length, `${name}: a name for each ink in Claude Code`)
    for (const fall of FALLS) {
      for (const [columns, rows] of SIZES) {
        for (const ms of TIMES) {
          for (const isDark of [true, false]) {
            const drawn = backdropOf({ scene: name, fall }, columns, rows, ms, isDark)

            sound(drawn.cells, drawn.inks, `${name} ${fall} ${columns}x${rows} at ${ms}`)
            assert.deepEqual(backdropOf({ scene: name, fall }, columns, rows, ms, isDark), drawn, `${name}: not the same twice`)
          }
        }
      }
    }
    assert.notDeepEqual(
      backdropOf({ scene: name, fall: 'normal' }, COLUMNS, ROWS, 0, true).cells,
      backdropOf({ scene: name, fall: 'normal' }, COLUMNS, ROWS, 4000, true).cells,
      `${name} stands still`,
    )
  }
})

test('every strip stays in its rows and its columns, and holds still when asked', () => {
  for (const name of NAMES) {
    const { strip } = SCENES[name]
    if (!strip) {
      assert.equal(stripRowsOf(name), 0)
      assert.deepEqual(stripOf(name, COLUMNS, 0).cells, [])
      continue
    }

    assert.ok(Number.isInteger(strip.rows) && strip.rows >= 1, `${name}: ${strip.rows} rows`)
    assert.ok(strip.frameMs > 0, `${name}: moves on every ${strip.frameMs} ms`)
    assert.equal(stripRowsOf(name), strip.rows)
    for (const columns of [1, 8, 40, 75, 200]) {
      for (const ms of [0, strip.frameMs, 3200, 60_000]) {
        const { cells, inks } = stripOf(name, columns, ms)

        sound(cells, inks, `${name}'s strip, ${columns} wide at ${ms}`)
        assert.deepEqual(inside(cells, columns, strip.rows), cells, `${name}'s strip, ${columns} wide at ${ms}, leaves its room`)
        assert.deepEqual(stripOf(name, columns, ms).cells, cells, `${name}'s strip: not the same twice`)
      }
      assert.deepEqual(strip.cells(columns, 60_000, true), strip.cells(columns, 0, true), `${name}'s strip moves when held still`)
    }
  }
})

test('every scene shows in a status line, no wider than the terminal', () => {
  for (const name of NAMES) {
    const { amounts, doing, row, strip } = SCENES[name]
    for (const fall of FALLS) {
      for (const isDark of [true, false]) {
        /** The status line at each of the times, without its colors. */
        const saidWhen = (isWorking: boolean) =>
          TIMES.map(ms =>
            statusOf({ showing: { scene: name, fall }, columns: COLUMNS, ms, isDark, isWorking, conversation: 'c' }).replace(/\x1b\[[0-9;]*m/g, ''),
          )
        const [idle, working] = [saidWhen(false), saidWhen(true)]
        for (const said of [...idle, ...working]) {
          const lines = said === '' ? [] : said.split('\n')

          assert.ok(lines.length <= Math.max(1, strip?.rows ?? 0), `${name}: ${lines.length} lines`)
          assert.ok(lines.every(line => [...line].length <= COLUMNS), `${name}: a line wider than the terminal`)
        }
        // While a turn runs, one of its words is there.
        if (doing.length > 0) {
          assert.ok(working.every(said => doing.some(word => said.includes(word))), `${name}: none of its words while a turn runs`)
        }
        /** What is there beside the word. */
        const cellsIn = (said: string) => doing.reduce((left, word) => left.replace(`${word}\u2026`, ''), said).trim()

        if (row) {
          const drawn = row(COLUMNS, 4000, amounts[fall], isDark)
          sound(drawn.cells, drawn.inks, `${name}'s row for a status line`)
        }
        if (strip || row) {
          // Its strip, or with no strip its row, is drawn with a turn running and without.
          const what = strip ? 'strip' : 'row'
          assert.ok(idle.some(said => cellsIn(said) !== ''), `${name}: nothing of its ${what} in a status line`)
          assert.ok(working.some(said => cellsIn(said) !== ''), `${name}: nothing of its ${what} beside its word`)
        } else {
          // With neither, its word is all a status line has of it: nothing between turns.
          assert.ok(doing.length > 0, `${name} has no strip, no row and no words, so a status line never shows it: give it a row`)
          assert.deepEqual([...idle, ...working.map(cellsIn)], [...idle, ...working].map(() => ''), `${name}: more than its word`)
        }
      }
    }
  }
})
