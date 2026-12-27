import assert from 'node:assert/strict'
import { test } from 'node:test'

import { NOTHING } from '../adapters/claude-code/hooks/lib/showing.ts'
import { Rig, apart, picture, screen, type } from './rig.ts'
import { STILL_MS } from './stage.ts'

const ALT = '\x1b[?1049h\x1b[H\x1b[2J'
const BEGIN = '\x1b[?2026h'
const END = '\x1b[?2026l'

/** What the program wrote, as the bytes it is made of, one character a byte. */
function bytesOf(text: string): string {
  return Buffer.from(text).toString('latin1')
}

/** A full-screen program with a few lines up, and room all around them. */
function fullScreen(): Rig {
  const rig = new Rig()
  rig.feed(`${ALT}\x1b[2;3Hone line\x1b[4;3Hand another\x1b[9;3H> `)

  return rig
}

test('with no scene, what reaches the terminal is the program byte for byte', () => {
  const rig = new Rig({ scene: NOTHING })
  const said = `${ALT}hello\r\n\x1b[31mred\x1b[0m \u2744 caf\u00e9\r\n`

  rig.feed(said)
  rig.settle()
  rig.feed('more\r\n')
  rig.settle()

  assert.equal(rig.ours(), '')
  assert.equal(rig.theirs(), bytesOf(`${said}more\r\n`))
  assert.deepEqual(picture(rig.real), picture(rig.bare))
})

test('the scene falls in blank cells, and never on a word or beside one', () => {
  const rig = fullScreen()

  rig.settle()

  const drops = rig.drops()
  assert.ok(drops.length > 10, `only ${drops.length} drops`)
  const rows = screen(rig.bare)
  for (const place of drops) {
    const [x, y] = place.split(',').map(Number) as [number, number]
    const beside = (rows[y] ?? '').padEnd(40).slice(Math.max(0, x - 2), x + 3)
    assert.equal(beside.trim(), '', `a drop at ${place} beside ${JSON.stringify(beside)}`)
  }
  assert.equal(rig.theirs(), bytesOf(`${ALT}\x1b[2;3Hone line\x1b[4;3Hand another\x1b[9;3H> `))
})

test('the scene is drawn in the colors the terminal takes, and faint in its own where it takes none', () => {
  const ours = (depth: 'true' | '256' | 'none'): string => {
    const rig = new Rig({ depth })
    rig.feed(`${ALT}\x1b[2;3Hone line\x1b[4;3Hand another\x1b[9;3H> `)
    rig.settle()
    assert.ok(rig.drops().length > 10, `only ${rig.drops().length} drops in ${depth}`)

    return rig.written.filter(({ isOurs }) => isOurs).map(({ text }) => text).join('')
  }

  assert.match(ours('true'), /\x1b\[0;38;2;\d+;\d+;\d+;49m/)
  assert.match(ours('256'), /\x1b\[0;38;5;\d+;49m/)
  assert.doesNotMatch(ours('256'), /38;2;/)
  // `NO_COLOR`: no color of the scene's own, and the cell's background as the program had it.
  assert.match(ours('none'), /\x1b\[0;2;49m/)
  assert.doesNotMatch(ours('none'), /38;/)
})

test('painting leaves the cursor, the colors and the next character where the program had them', () => {
  const rig = fullScreen()
  rig.feed('\x1b[1;4;38;5;208;44m\x1b[6;7H')

  rig.settle()
  assert.ok(rig.stage.count > 0)
  rig.feed('styled')
  rig.stage.clear()

  assert.deepEqual(picture(rig.real), picture(rig.bare))
})

test('taking the scene away leaves the screen exactly as the program wrote it', () => {
  const rig = fullScreen()
  // A row of written spaces on a color of its own, beside rows never written at all.
  rig.feed('\x1b[6;1H\x1b[48;5;24m                    \x1b[0m\x1b[9;5H')

  rig.settle()
  rig.tick()
  rig.tick()
  assert.ok(rig.stage.count > 0)
  rig.stage.show(NOTHING)

  assert.equal(rig.stage.count, 0)
  assert.deepEqual(picture(rig.real), picture(rig.bare))
})

test('frames move, and a frame that changes nothing writes nothing', () => {
  const rig = fullScreen()
  rig.settle()
  const first = rig.drops()
  const before = rig.written.length

  rig.stage.tick(rig.now)
  assert.equal(rig.written.length, before, 'the same moment wrote again')

  rig.tick(400)
  assert.notDeepEqual(rig.drops(), first)
  assert.ok(rig.written.length > before)
})

test('nothing is painted inside a synchronized block, or in the middle of a sequence', () => {
  const rig = fullScreen()

  rig.feed(`${BEGIN}\x1b[5;5Hhalf a frame`)
  rig.settle()
  assert.equal(rig.ours(), '')

  rig.feed(`${END}\x1b[6;`)
  rig.settle()
  assert.equal(rig.ours(), '')

  rig.feed('1Hx')
  rig.settle()
  assert.ok(rig.ours().length > 0)
  assert.ok(rig.stage.count > 0)
})

test('nothing is painted while half of a character is still to come', () => {
  const rig = fullScreen()
  const snowflake = Buffer.from('\u2744')

  rig.stage.feed(snowflake.subarray(0, 2), rig.now)
  rig.settle()
  assert.equal(rig.ours(), '')

  rig.stage.feed(snowflake.subarray(2), rig.now)
  rig.settle()
  assert.ok(rig.stage.count > 0)
})

test('output that moves nothing leaves the scene up, and is written through as it came', () => {
  const rig = fullScreen()
  rig.settle()
  const from = rig.written.length

  // What a spinner does: go somewhere, set a color, write, erase the rest of the line.
  rig.feed(`${BEGIN}\x1b[9;5H\x1b[36mworking\x1b[0m\x1b[K\x1b[9;5H${END}`)

  assert.equal(rig.ours(from), '', 'the scene was erased for output that moved nothing')
  assert.ok(rig.stage.count > 0)
  rig.tick()
  rig.stage.clear()
  assert.deepEqual(picture(rig.real), picture(rig.bare))
})

test('a frame the pipe cut in two is held and judged whole', () => {
  const rig = fullScreen()
  rig.settle()
  const from = rig.written.length

  rig.feed(`${BEGIN}\x1b[9;5H\x1b[36mwork`)
  assert.equal(rig.written.length, from, 'half a frame went through before the rest came')
  rig.feed(`ing\x1b[0m${END}`)

  assert.equal(rig.ours(from), '')
  assert.ok(rig.theirs().endsWith(bytesOf(`${BEGIN}\x1b[9;5H\x1b[36mworking\x1b[0m${END}`)))
  assert.ok(rig.stage.count > 0)
})

test('half a frame is not held for long: the scene goes, and the bytes follow', () => {
  const rig = fullScreen()
  rig.settle()
  const from = rig.written.length

  rig.feed(`${BEGIN}\x1b[9;5Hslow`)
  rig.tick(50)

  assert.equal(rig.stage.count, 0)
  assert.equal(rig.written.at(-1)?.text, `${BEGIN}\x1b[9;5Hslow`)
  assert.ok(rig.ours(from).length > 0)
  type(rig.bare, END)
  type(rig.real, END)
  assert.deepEqual(picture(rig.real), picture(rig.bare))
})

test('what the program writes over a drop is the program\u2019s, and is never erased', () => {
  const rig = fullScreen()
  rig.settle()

  // The whole screen, written over in place.
  let fill = ''
  for (let y = 1; y <= 10; y++) {
    fill += `\x1b[${y};1H${'#'.repeat(40)}`
  }
  rig.feed(`${fill}\x1b[1;1H`)
  rig.tick()
  rig.tick()

  assert.equal(rig.stage.count, 0)
  assert.deepEqual(picture(rig.real), picture(rig.bare))
})

test('the scene is gone before anything scrolls, so none of it reaches the scrollback', () => {
  const rig = new Rig({ rows: 8, before: ['$ ls', 'a  b  c', '$ run'] })
  rig.settle()
  assert.ok(rig.stage.count > 0)

  for (let line = 0; line < 30; line++) {
    rig.feed(`line ${line}\r\n`)
    rig.tick()
  }
  rig.settle()
  assert.ok(rig.stage.count > 0)
  rig.feed('one more\r\n')

  assert.ok(rig.real.buffer.active.baseY > 20)
  assert.equal(rig.stage.count, 0)
  assert.deepEqual(picture(rig.real), picture(rig.bare))
})

test('what was on the terminal before the program is never painted on', () => {
  const rig = new Rig({ rows: 12, before: ['$ ls', '', '', 'a  b  c', '$ run'] })

  rig.settle()

  const rows = rig.drops().map(place => Number(place.split(',')[1]))
  assert.ok(rows.length > 0)
  assert.ok(Math.min(...rows) >= 5, `a drop on row ${Math.min(...rows)}, above where the program began`)
})

test('with no word of where the cursor started, nothing is painted until the screen is cleared', () => {
  const rig = new Rig({ before: ['$ run'], isBlind: true })

  rig.feed('hello\r\n')
  rig.settle()
  assert.equal(rig.ours(), '')

  rig.feed('\x1b[H\x1b[2Jfresh\r\n')
  rig.settle()
  assert.ok(rig.stage.count > 0)
  rig.stage.clear()
  assert.deepEqual(picture(rig.real), picture(rig.bare))
})

test('an inline program that inserts its history above itself, as Codex does', () => {
  const rig = new Rig({ columns: 60, rows: 16, before: ['$ codex'] })
  // The viewport: a prompt and a footer, drawn at the cursor.
  rig.feed(`${BEGIN}\x1b[2;1H\x1b[J\x1b[3;1H> ask\x1b[5;3Hfooter\x1b[3;3H${END}`)
  rig.settle()
  assert.ok(rig.stage.count > 0)

  for (let turn = 0; turn < 12; turn++) {
    // Push the viewport down a row while there is room, then scroll a line in above it.
    const top = Math.min(2 + turn, 11)
    const prompt = Math.min(top + 2, 12)
    rig.feed(
      `${BEGIN}\x1b[${top};1H\x1b[J` +
        (top < 11 ? `\x1b[${top};16r\x1b[${top};1H\x1bM\x1b[r` : '') +
        `\x1b[1;${Math.min(top, 10)}r\x1b[${Math.min(top, 10)};1H\r\n\x1b[Kanswer ${turn}\x1b[r` +
        `\x1b[${prompt};1H> ask\x1b[${prompt + 2};3Hfooter\x1b[${prompt};3H${END}`,
    )
    rig.tick()
    if (turn % 4 === 3) {
      rig.settle()
      assert.ok(rig.stage.count > 0, `no scene after turn ${turn}`)
    }
  }
  rig.settle()
  rig.stage.clear()

  assert.ok(rig.real.buffer.active.baseY > 0)
  assert.deepEqual(picture(rig.real), picture(rig.bare))
})

test('a program that keeps the cursor\u2019s save slot gets it back untouched', () => {
  const rig = fullScreen()

  rig.feed('\x1b[3;9H\x1b[35m\x1b7\x1b[8;1H\x1b[0m')
  rig.settle()
  rig.tick()
  assert.ok(rig.stage.count > 0)
  assert.ok(!rig.ours().includes('\x1b7'), 'the save slot was written over')
  rig.feed('\x1b8saved')
  rig.stage.clear()

  assert.deepEqual(picture(rig.real), picture(rig.bare))
})

test('a wrap owed at the right edge is still owed after a drawing', () => {
  // What fills the row last: a letter, the background, the corner of a frame in its colors.
  for (const last of ['x', '\x1b[48;2;20;20;20m ', '\x1b[1;7;38;5;208m\u256f']) {
    const rig = new Rig({ columns: 20, rows: 6 })
    // Colors, the cursor and a block's end after it change nothing of that.
    rig.feed(`${ALT}${BEGIN}\x1b[2;1H${'x'.repeat(19)}${last}\x1b[0m\x1b[35m\x1b[?25l${END}`)

    // Not at once: the next row may be on its way.
    rig.tick()
    assert.equal(rig.ours(), '')
    rig.settle()
    rig.tick(400)
    assert.ok(rig.stage.count > 0)
    assert.equal(picture(rig.real).at(-1), picture(rig.bare).at(-1))
    assert.ok(!rig.ours().includes('\x1b7'), 'it was left to the terminal, and not all of them keep it')

    rig.feed('y')
    rig.stage.clear()
    assert.equal(screen(rig.real)[2]?.charAt(0), 'y')
    assert.deepEqual(picture(rig.real), picture(rig.bare))
  }
})

test('at the foot of the screen too, where the next character scrolls it', () => {
  const rig = new Rig({ columns: 20, rows: 6 })
  rig.feed(`\x1b[H\x1b[2J\x1b[6;1H${'x'.repeat(20)}`)
  rig.settle()
  assert.ok(rig.stage.count > 0)

  rig.feed('y')

  assert.equal(rig.stage.count, 0)
  assert.equal(rig.real.buffer.active.baseY, 1)
  assert.deepEqual(picture(rig.real), picture(rig.bare))
})

test('where a wrap owed could not be brought about again just the same, the scene waits', () => {
  const row = 'x'.repeat(20)
  const ends = {
    'an erase, which some terminals start at the last cell': `${row}\x1b[K`,
    'an underline, whose style is not known': `${'x'.repeat(19)}\x1b[4mx\x1b[0m`,
    'a link': `${'x'.repeat(19)}\x1b]8;;http://example.com\x1b\\x\x1b]8;;\x1b\\`,
    'a wide character': `${'x'.repeat(18)}\u4e2d`,
  }
  for (const [what, end] of Object.entries(ends)) {
    const rig = new Rig({ columns: 20, rows: 6 })
    rig.feed(`${ALT}\x1b[2;1H${end}`)

    rig.settle()
    assert.equal(rig.ours(), '', what)
    rig.feed('y')
    rig.settle()
    assert.ok(rig.stage.count > 0, what)
  }
})

test('a drop keeps off a cell that is blank but styled, and off the cursor', () => {
  const rig = new Rig({ columns: 30, rows: 6 })
  rig.feed(`${ALT}\x1b[2;1H\x1b[7m${' '.repeat(30)}\x1b[0m\x1b[3;1H\x1b[4m${' '.repeat(30)}\x1b[0m\x1b[5;15H`)

  for (let frame = 0; frame < 40; frame++) {
    rig.tick()
    for (const place of rig.drops()) {
      const [x, y] = place.split(',').map(Number) as [number, number]
      assert.ok(y !== 1 && y !== 2, `a drop at ${place}, on a styled row`)
      assert.ok(y !== 4 || Math.abs(x - 14) > 2, `a drop at ${place}, at the cursor`)
    }
  }
  assert.ok(rig.ours().length > 0)
})

test('a program that repaints on another background moves the scene there, and off the old one', () => {
  const rig = fullScreen()
  rig.settle()
  assert.ok(rig.drops().some(place => Number(place.split(',')[1]) >= 7))

  // Seven rows of the ten, in place, so the scene stays up through it.
  const rows = Array.from({ length: 7 }, (_, y) => `\x1b[${y + 1};1H${' '.repeat(39)}`)
  rig.feed(`${BEGIN}\x1b[48;5;24m${rows.join('')}\x1b[0m\x1b[9;5H${END}`)

  for (let frame = 0; frame < 20; frame++) {
    rig.tick()
    const drops = rig.drops().map(place => Number(place.split(',')[1]))
    assert.ok(drops.length > 0, `nothing on the new background at frame ${frame}`)
    assert.ok(Math.max(...drops) < 7, `a drop on row ${Math.max(...drops)}, on the old background`)
  }
  rig.stage.clear()
  assert.deepEqual(picture(rig.real), picture(rig.bare))
})

test('a cell the program writes again on another background is put back with the new one', () => {
  // Every row, in place: the sign's cells are up before it and after it.
  for (const color of ['44', '48;5;24', '1;31']) {
    const rig = fullScreen()
    rig.settle()
    rig.tick()
    assert.ok(rig.stage.count > 0)

    const rows = Array.from({ length: 10 }, (_, y) => `\x1b[${y + 1};1H${' '.repeat(39)}`)
    rig.feed(`${BEGIN}\x1b[${color}m${rows.join('')}\x1b[0m\x1b[9;5H${END}`)
    for (let frame = 0; frame < 20; frame++) {
      rig.tick()
      assert.ok(rig.stage.count > 0, `nothing on ${color} at frame ${frame}`)
    }
    rig.stage.clear()

    assert.deepEqual(picture(rig.real), picture(rig.bare), color)
  }
})

test('after a resize nothing is painted until the program has cleared the screen', () => {
  const rig = fullScreen()
  rig.settle()
  const from = rig.written.length

  rig.stage.resize(50, 12, rig.now)
  rig.settle()
  rig.feed('\x1b[3;3Hstill here')
  rig.settle()
  assert.equal(rig.ours(from), '')

  rig.feed('\x1b[H\x1b[2J\x1b[2;3Hredrawn')
  rig.settle()
  assert.ok(rig.stage.count > 0)
})

test('the scene rests in the background, and comes back with the focus', () => {
  const rig = fullScreen()
  rig.settle()

  rig.stage.focus(false)
  rig.settle()
  assert.equal(rig.stage.count, 0)
  assert.deepEqual(picture(rig.real), picture(rig.bare))

  rig.stage.focus(true)
  rig.settle()
  assert.ok(rig.stage.count > 0)
})

test('a picture on the screen keeps the scene off until the screen is cleared', () => {
  const rig = fullScreen()

  rig.feed('\x1b_Gf=24,s=1,v=1;AAAA\x1b\\')
  rig.settle()
  assert.equal(rig.ours(), '')

  rig.feed('\x1b[H\x1b[2J')
  rig.settle()
  assert.ok(rig.stage.count > 0)
})

test('the cursor is out of sight while a frame is drawn, and stays hidden where the program hid it', () => {
  const rig = fullScreen()
  rig.settle()

  // A terminal that draws as it reads would else show the cursor at each drop on the way.
  assert.match(rig.ours(), /^\x1b\[\?2026h\x1b\[\?25l/)
  assert.match(rig.ours(), /\x1b\[\?25h\x1b\[\?2026l$/)

  rig.feed('\x1b[?25l')
  const from = rig.written.length
  rig.tick()
  rig.tick()

  assert.ok(rig.ours(from).length > 0)
  assert.ok(!rig.ours(from).includes('\x1b[?25'), 'the cursor the program hid was touched')
  rig.stage.clear()
  assert.deepEqual(picture(rig.real), picture(rig.bare))
})

test('should the emulator fail, the scene is taken away and the program carries on alone', () => {
  const rig = fullScreen()
  rig.settle()
  assert.ok(rig.stage.count > 0)
  const before = rig.theirs()

  rig.stage.shadow.write = () => {
    throw new Error('the emulator fell over')
  }
  rig.feed('\x1b[5;5Hstill here')

  assert.equal(rig.stage.hasFailed, true)
  assert.match(String(rig.stage.failure), /fell over/)
  assert.equal(rig.stage.count, 0)
  assert.deepEqual(rig.drops(), [])
  assert.equal(rig.theirs(), `${before}\x1b[5;5Hstill here`)

  // From here on it only passes things through.
  const from = rig.written.length
  rig.feed('\r\nand more\x1b[')
  rig.settle()
  rig.feed('2J')
  assert.equal(rig.ours(from), '')
  assert.equal(rig.theirs(), `${before}\x1b[5;5Hstill here\r\nand more\x1b[2J`)
})

test('a program that restores a cursor it never saved is on its own until it clears the screen', () => {
  const rig = new Rig()
  rig.settle()
  assert.ok(rig.stage.count > 0)

  // Where that lands is whatever the terminal last had saved, which no wrapper can know.
  rig.feed('\x1b8')
  rig.settle()
  assert.equal(rig.stage.count, 0)
  assert.deepEqual(rig.drops(), [])

  rig.feed('\x1b[H\x1b[2J')
  rig.settle()
  assert.ok(rig.stage.count > 0)
})

test('a cursor saved where nobody knows it is, and restored, is left where the terminal has it', () => {
  // A row has gone since the first was saved, and terminals differ on whether it goes along. Seed 71803 came to this.
  const lost = '\x1b[3;1H\x1b7\x1b[10;1H\n\x1b8'
  const rig = new Rig({ before: ['$ before'] })
  rig.feed(`${lost}\x1b[?1049h\x1b7\x1b[H\x1b[2J\x1b8`)
  rig.settle()
  rig.tick()

  assert.equal(picture(rig.real).at(-1), picture(rig.bare).at(-1))
  assert.equal(rig.stage.count, 0)
  // Once it is sent to a place, the scene is back.
  rig.feed('\x1b[H\x1b[2J')
  rig.settle()
  assert.ok(rig.stage.count > 0)

  const resized = new Rig({ before: ['long ago '.repeat(9), '$ run'] })
  resized.feed('hello\x1b7')
  for (const terminal of [resized.real, resized.bare]) {
    terminal.resize(20, 10)
  }
  resized.stage.resize(20, 10, resized.now)
  resized.feed('\x1b[H\x1b[J\x1b8')
  resized.settle()
  resized.tick()
  assert.equal(picture(resized.real).at(-1), picture(resized.bare).at(-1))
  assert.equal(resized.stage.count, 0)
})

/** A number in [0, 1) from a seed, the same every run. */
function dice(seed: number): () => number {
  let state = seed

  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0

    return state / 4294967296
  }
}

/**
 * Something a program might write: text, moves, colors, scrolls, clears,
 * blocks, the other screen. It restores the cursor only where it saved it, and
 * leaves the other screen only when on it: a wrapper cannot stand in for what
 * a terminal's save slot holds when a program reads it without having written it.
 */
function writer(roll: () => number, columns: number, rows: number): () => string {
  const pick = <Kind>(of: readonly Kind[]): Kind => of[Math.floor(roll() * of.length)] as Kind
  const row = () => 1 + Math.floor(roll() * rows)
  const column = () => 1 + Math.floor(roll() * columns)
  const count = () => 1 + Math.floor(roll() * 3)
  const words = ['hi', 'word', 'a longer run of text', '\u2744', 'caf\u00e9', '\u4e2d\u6587']
  words.push('x'.repeat(columns), ' '.repeat(9))
  let isAlt = false
  let saved = { normal: false, alt: false }
  const makers: (() => string)[] = [
    () => pick(words),
    () => pick(words),
    () => `\x1b[${row()};${column()}H`,
    () => `\x1b[${row()};${column()}H${pick(words)}`,
    () => '\r\n',
    () => '\n',
    () => '\r',
    () => `\x1b[${pick([0, 1, 2, 3, '4:3', 7, 31, 42, 94, '38;5;99', '48;2;10;20;30', 39, 49, 22, 27])}m`,
    () => `\x1b[${pick(['', 0, 1, 2])}K`,
    () => `\x1b[${pick(['', 0, 1, 2, 3])}J`,
    () => `\x1b[${count()}${pick(['A', 'B', 'C', 'D', 'S', 'T', 'L', 'M', '@', 'P', 'X'])}`,
    () => pick(['\x1bM', '\x1bD', '\x1bE']),
    () => {
      const isSaving = !saved[isAlt ? 'alt' : 'normal'] || roll() < 0.5
      saved[isAlt ? 'alt' : 'normal'] = true

      return isSaving ? pick(['\x1b7', '\x1b[s']) : pick(['\x1b8', '\x1b[u'])
    },
    () => {
      const top = row()

      return `\x1b[${top};${Math.min(rows, top + count())}r`
    },
    () => '\x1b[r',
    () => {
      isAlt = !isAlt

      return isAlt ? pick(['\x1b[?1049h', '\x1b[?1049h\x1b[H\x1b[2J']) : '\x1b[?1049l'
    },
    () => pick([BEGIN, END, END]),
    () => pick(['\x1b[4h', '\x1b[4l', '\x1b[4l', '\x1b[?6h', '\x1b[?6l', '\x1b[?6l', '\x1b[?7l', '\x1b[?7h']),
    () => pick(['\x1b(0', '\x1b(B', '\x1b(B', '\x0e', '\x0f', '\x0f']),
    () => pick(['\x1b]8;;http://example.com\x1b\\', '\x1b]8;;\x1b\\', '\x1b]0;title\x07']),
    () => pick(['\x1b[?25l', '\x1b[?25h', '\x1b[?25h', '\x1b[2 q', '\x1b[?2004h', '\x1b[c', '\x1b[?25s', '\x1b[?25r']),
    () => {
      isAlt = false
      saved = { normal: false, alt: false }

      return '\x1bc'
    },
  ]

  return () => pick(makers)()
}

/** The seeds to try: 80 of them, or as many as `CLINT_SEEDS=from-to` names, for a longer hunt. */
const [FIRST = 1, LAST = 80] = (process.env.CLINT_SEEDS ?? '').split('-').filter(Boolean).map(Number)

test('whatever a program writes, cut anywhere, the terminal is as the program alone would leave it', () => {
  let painted = 0
  for (let seed = FIRST; seed <= LAST; seed++) {
    const roll = dice(seed)
    const [columns, rows] = [24 + Math.floor(roll() * 30), 6 + Math.floor(roll() * 10)]
    const rig = new Rig({ columns, rows, before: seed % 3 === 0 ? [] : ['$ before', '$ run'] })
    const write = writer(roll, columns, rows)
    let said = ''
    for (let step = 0; step < 150; step++) {
      let piece = ''
      for (let part = Math.floor(roll() * 4); part >= 0; part--) {
        piece += write()
      }
      // The pipe cuts where it likes, even inside a sequence or a character.
      const bytes = Buffer.from(piece)
      const cut = Math.floor(roll() * (bytes.length + 1))
      for (const part of roll() < 0.4 ? [bytes.subarray(0, cut), bytes.subarray(cut)] : [bytes]) {
        if (part.length > 0) {
          type(rig.bare, part)
          rig.stage.feed(part, rig.now)
        }
      }
      said += piece
      rig.tick(roll() < 0.3 ? 2500 : 100)
      if (roll() < 0.1) {
        rig.tick(2500)
      }
      const where = `seed ${seed}, step ${step}, after ${JSON.stringify(piece)}`
      const [real, bare] = [picture(rig.real), picture(rig.bare)]
      assert.equal(real.at(-1), bare.at(-1), `${where}: the cursor`)
      if (rig.stage.count === 0) {
        assert.deepEqual(real, bare, where)
      } else {
        painted++
        // With the scene up, what has scrolled away is still the program's alone.
        const above = rig.real.buffer.active.baseY
        assert.deepEqual(real.slice(0, above), bare.slice(0, above), `${where}: the scrollback`)
      }
    }
    rig.stage.clear()
    // What is printed next lands the same: the colors, and a wrap owed at the edge.
    type(rig.real, 'Zz')
    type(rig.bare, 'Zz')

    assert.equal(rig.theirs(), bytesOf(said), `seed ${seed}: the program's bytes were changed`)
    assert.deepEqual(picture(rig.real), picture(rig.bare), `seed ${seed}, at the end`)
    assert.equal(rig.stage.hasFailed, false, `seed ${seed}: the stage gave up`)
  }

  // The scene was up for a good part of it: a stage that never paints passes all of the above.
  assert.ok(painted > (LAST - FIRST + 1) * 25, `painted in ${painted} steps`)
})

test('a drop goes in the color that an erase from the last cell of the screen left there', () => {
  // The terminal has rows above its screen; the emulator the stage reads has none, and falls over on this erase alone.
  const above = Array.from({ length: 20 }, (_, row) => `$ ${row}`)
  for (const [what, erase] of Object.entries({ plain: '\x1b[1J', 'at the edge': 'x\x1b[1J' })) {
    const rig = new Rig({ before: above })
    rig.feed(`\x1b[H\x1b[2Jgone\x1b[3;1Hgone\x1b[10;40H\x1b[41m${erase}\x1b[0m\x1b[5;5Hhere`)
    rig.settle()
    assert.ok(rig.stage.count > 10, `${what}: ${rig.stage.count} drops`)
    for (const at of rig.drops()) {
      const [x, y] = at.split(',').map(Number)
      const line = rig.real.buffer.active.getLine(rig.real.buffer.active.baseY + (y ?? 0))
      assert.equal(line?.getCell(x ?? 0)?.getBgColor(), 1, `${what}: the drop at ${at}`)
    }
    rig.stage.clear()

    assert.deepEqual(apart(rig.real, rig.bare), [], what)
  }
})

test('a last cell is not printed again where terminals may have printed it in different character sets', () => {
  // Seed 90800 came to this: a letter at the end of a full row turned into a line.
  const full = 'x'.repeat(40)
  const cases = {
    'after the other screen': `\x1b[?1049h\x1b(0\x1b[?1049l\x0f${full}`,
    'after a cursor restored': `\x1b7\x1b(0\x1b8\x0f${full}`,
    'with the plain set chosen since': `\x1b7\x1b(0\x1b8\x0f${full}\x1b(B`,
    'one character from another set': `\x1b*0${full.slice(1)}\x1bNx`,
  }
  for (const [what, said] of Object.entries(cases)) {
    const rig = new Rig()
    rig.feed(`\x1b[H\x1b[2J${said}`)
    rig.settle()
    rig.tick()
    assert.doesNotMatch(rig.ours(), /[x\u2502]\x1b/, what)
    assert.equal(rig.stage.count, 0, what)
    // The program goes on in a set of its own choice, and the scene is back.
    rig.feed('\x1b(B\x0f\r\n')
    rig.settle()
    assert.ok(rig.stage.count > 0, what)
    rig.stage.clear()
    assert.deepEqual(apart(rig.real, rig.bare), [], what)
  }
  const plain = new Rig()
  plain.feed(`\x1b[H\x1b[2J${full}`)
  plain.settle()
  assert.match(plain.ours(), /x\x1b\[0m/, 'and is where they all print it the same')
})

test('nothing the stage writes sets more than sixteen numbers of color in one sequence', () => {
  const pen = '\x1b[1;2;3;5;8;7;9;53;38;2;1;2;3;48;2;4;5;6m'
  const cases = {
    'the cursor saved': `\x1b7${pen}`,
    'an underline': `${pen}\x1b[4m`,
    'a wrap owed': `\x1b[5;1H${'x'.repeat(39)}${pen}\u256f`,
    'a wrap owed, and the cursor saved': `\x1b7\x1b[5;1H${'x'.repeat(39)}${pen}\u256f`,
    'blanks that keep it all': `\x1b7\x1b[1;2;3;5;8;38;2;1;2;3;48;2;4;5;6m${' '.repeat(39 * 6)}\x1b[2;2H`,
  }
  for (const [what, said] of Object.entries(cases)) {
    const rig = new Rig()
    rig.feed(`\x1b[H\x1b[2J${said}`)
    rig.settle()
    rig.tick()
    assert.ok(rig.stage.count > 0, what)
    rig.stage.clear()
    for (const [sequence, words] of rig.ours().matchAll(/\x1b\[([\d;:]*)m/g)) {
      assert.ok((words ?? '').split(/[;:]/).length <= 16, `${what}: ${JSON.stringify(sequence)}`)
    }
    assert.deepEqual(apart(rig.real, rig.bare), [], what)
  }
})

const IDLE_MS = 5 * 60_000

/** A rig where the scene may take the whole screen, with this on it, once it has. */
function idling(said: string, options: ConstructorParameters<typeof Rig>[0] = {}): Rig {
  const rig = new Rig({ before: ['$ before', 'long ago '.repeat(6), '$ run'], ...options })
  rig.stage.idleAfter(IDLE_MS)
  rig.feed(said)
  rig.settle()
  rig.tick(IDLE_MS)

  return rig
}

/** Everything that may be on when the scene takes the screen, on whichever screen it is. */
const SAID = {
  text: 'hello\r\nthere \u2744 caf\u00e9 ',
  colors: '\x1b[1;2;3;38;5;208;44mone\x1b[0;4;7;9;53;91mtwo\x1b[0;5;8;38;2;1;2;3;48;5;1mthree\x1b[0;35;48;5;24m\x1b[K\r\n  \x1b[1;32m',
  'wide characters': '\u4e2d\u6587\x1b[41m\u2705\x1b[m ok',
  'lines from the graphics set': '\x1b(0lqqk\x1b(B\r\nx',
  'a scroll region': '\x1b[3;6r\x1b[4;2Hin it',
  'the cursor saved': '\x1b[4;9H\x1b[35m\x1b7\x1b[2;1H\x1b[0mlater',
  'a wrap owed': `\x1b[5;1H${'x'.repeat(39)}\x1b[1;34m\u256f\x1b[0;33m`,
  'an underline on': '\x1b[4mlink',
  'the cursor hidden': '\x1b[?25l\x1b[?1000h\x1b[?1006h\x1b[?2004h\x1b[?1hmenu',
}

test('after a while with no key and no output the scene has the whole screen, and a key gives it back as it was', () => {
  for (const start of ['\x1b[H\x1b[2J', '', ALT]) {
    for (const [what, said] of Object.entries(SAID)) {
      const where = `${what}, ${start === ALT ? 'on the other screen' : 'on the main screen'}`
      const rig = idling(`${start}${said}`)
      if (what === 'the cursor saved' && start !== ALT) {
        // The way to the other screen saves the cursor, and the program has its own saved there.
        assert.equal(rig.stage.isCovered, false, where)
        rig.stage.clear()
        assert.deepEqual(apart(rig.real, rig.bare), [], where)
        continue
      }

      assert.equal(rig.stage.isCovered, true, where)
      rig.tick()
      const shown = screen(rig.real).join('\n')
      assert.match(shown, /B A R/, `${where}: the strip`)
      assert.doesNotMatch(shown, /hello|there|one|link|menu|x/, where)
      assert.equal(rig.real.buffer.active.type, 'alternate')
      assert.match(picture(rig.real).at(-1) ?? '', /hidden$/)

      assert.equal(rig.stage.isCovered, true)
      rig.stage.stir()
      assert.equal(rig.stage.isCovered, false)
      assert.deepEqual(apart(rig.real, rig.bare), [], where)
      for (const next of ['next', '\x1b8', '\r\n\n\n\n\n\n\n\n']) {
        if (next !== '\x1b8' || what === 'the cursor saved') {
          type(rig.real, next)
          type(rig.bare, next)
        }
      }
      assert.deepEqual(apart(rig.real, rig.bare), [], `${where}: what comes next`)
    }
  }
})

test('output gives the screen back first, then goes through as it came', () => {
  for (const start of ['', ALT]) {
    const rig = idling(`${start}hello`)
    assert.equal(rig.stage.isCovered, true)
    const from = rig.written.length

    rig.feed('\x1b[2;2Hdone\x1b[')
    assert.equal(rig.stage.isCovered, false)
    assert.deepEqual(rig.written.slice(from).map(({ isOurs }) => isOurs), [true, false])
    rig.feed('0m!')

    assert.deepEqual(apart(rig.real, rig.bare), [])
    assert.equal(rig.theirs(), bytesOf(`${start}hello\x1b[2;2Hdone\x1b[0m!`))
    // From there it has to be quiet for as long again.
    rig.settle()
    rig.tick(IDLE_MS - 5000)
    assert.equal(rig.stage.isCovered, false)
    rig.tick(6000)
    assert.equal(rig.stage.isCovered, true)
  }
})

test('every other way it can end gives the screen back too', () => {
  const ways: Record<string, (rig: Rig) => void> = {
    'the scene turned off': rig => rig.stage.show(NOTHING),
    'idle turned off': rig => rig.stage.idleAfter(0),
    'the window in the background': rig => rig.stage.focus(false),
    'the wrapper leaving': rig => rig.stage.clear(),
    'the emulator failing': rig => {
      rig.stage.shadow.write = () => {
        throw new Error('the emulator fell over')
      }
      rig.feed('on')
    },
    'a drawing failing': rig => {
      rig.stage.show({ scene: 'none' as 'winter', fall: 'heavy' })
      rig.tick()
      assert.equal(rig.stage.hasFailed, true)
    },
  }
  for (const start of ['', ALT]) {
    for (const [what, end] of Object.entries(ways)) {
      const rig = idling(`${start}hello\r\n\x1b[31m`)
      assert.equal(rig.stage.isCovered, true, what)
      rig.tick()

      end(rig)
      assert.equal(rig.stage.isCovered, false, what)
      assert.deepEqual(apart(rig.real, rig.bare), [], what)
    }
  }
})

test('a scene that is said again each frame does not put it off, and one just picked does', () => {
  const rig = new Rig()
  rig.stage.idleAfter(IDLE_MS)
  rig.feed(`${ALT}hello`)
  rig.tick()
  for (let minute = 0; minute < 4; minute++) {
    rig.stage.show({ scene: 'chatsubo', fall: 'heavy' })
    rig.tick(60_000)
  }
  assert.equal(rig.stage.isCovered, false)
  rig.stage.show({ scene: 'winter', fall: 'heavy' })
  rig.tick(60_000)
  assert.equal(rig.stage.isCovered, false)
  rig.tick(IDLE_MS)
  assert.equal(rig.stage.isCovered, true)
})

test('another scene picked meanwhile takes the place of the first', () => {
  const rig = idling(`${ALT}hello`)

  rig.stage.show({ scene: 'winter', fall: 'heavy' })
  rig.tick()

  assert.equal(rig.stage.isCovered, true)
  assert.doesNotMatch(screen(rig.real).join('\n'), /B A R|\u2502/)
  rig.stage.stir()
  assert.deepEqual(apart(rig.real, rig.bare), [])
})

test('a window that changes size gets the screen back at its new size', () => {
  for (const start of ['', ALT]) {
    for (const [columns, rows] of [[60, 14], [25, 6], [40, 7], [70, 10]] as const) {
      const rig = idling(`${start}hello\r\n${'long '.repeat(7)}\r\n\x1b[1;36m> `)
      assert.equal(rig.stage.isCovered, true)

      rig.real.resize(columns, rows)
      rig.bare.resize(columns, rows)
      rig.stage.resize(columns, rows, rig.now)

      assert.equal(rig.stage.isCovered, false)
      assert.deepEqual(apart(rig.real, rig.bare), [], `${columns} by ${rows}`)
      rig.tick(IDLE_MS * 2)
      rig.tick(IDLE_MS * 2)
      assert.equal(rig.stage.isCovered, false, 'nobody knows what is on it until the program has cleared it')
    }
  }
})

test('the scene moves for a while, then holds still and writes nothing', () => {
  const rig = idling(`${ALT}hello`)
  const from = rig.written.length
  rig.tick()
  rig.tick()
  assert.ok(rig.written.length > from)

  rig.tick(STILL_MS)
  const still = rig.written.length
  const shown = screen(rig.real)
  for (let frame = 0; frame < 20; frame++) {
    rig.tick()
  }
  assert.equal(rig.written.length, still)
  assert.deepEqual(screen(rig.real), shown)
  rig.stage.stir()
  assert.deepEqual(apart(rig.real, rig.bare), [])
})

test('a key and the focus put it off, and with no scene or no time set it never comes', () => {
  const rig = idling(`${ALT}hello`)
  rig.stage.stir()
  rig.tick()
  for (let minute = 0; minute < 10; minute++) {
    rig.tick(IDLE_MS - 1000)
    assert.equal(rig.stage.isCovered, false)
    rig.stage.stir()
    assert.equal(rig.stage.isCovered, false)
    rig.tick()
  }
  rig.stage.focus(false)
  rig.tick(IDLE_MS)
  rig.tick(IDLE_MS)
  assert.equal(rig.stage.isCovered, false)
  // Somebody has just come back to the window.
  rig.stage.focus(true)
  rig.tick()
  assert.equal(rig.stage.isCovered, false)
  rig.tick(IDLE_MS)
  assert.equal(rig.stage.isCovered, true)

  for (const [scene, ms] of [[NOTHING, IDLE_MS], [undefined, 0]] as const) {
    const never = new Rig({ scene })
    never.stage.idleAfter(ms)
    never.feed(`${ALT}hello`)
    never.tick(IDLE_MS)
    never.tick(IDLE_MS)
    assert.equal(never.stage.isCovered, false)
  }
})

test('a screen that could not be given back just as it was is never taken', () => {
  const [other, main] = [
    {
      'a link': '\x1b]8;;http://example.com\x1b\\here\x1b]8;;\x1b\\',
      'an underline of another style': '\x1b[4:3mwavy\x1b[0m',
      'an underline in a color': '\x1b[4;58;5;196mred\x1b[0m',
      'a double underline': '\x1b[21mtwice\x1b[0m',
      'an accent of its own': 'cafe\u0301',
      'an emoji made of several': '\u26a0\ufe0f careful',
      'a newer emoji': '\u{1fae0}',
      'a character the pipe lost half of': '\x1b[3;3H\u2744'.slice(0, -1),
      'a picture': '\x1b_Gf=24,s=1,v=1;AAAA\x1b\\',
      'a row of double height': '\x1b#3big',
      'a rectangle filled': '\x1b[88;1;1;3;3$x',
      'a row that runs on': 'x'.repeat(45),
      'margins': '\x1b[?69h\x1b[5;20s\x1b[?69l',
      'a protected character': '\x1b[1"qkept\x1b[0"q',
      'the oldest way in': '\x1b[?1049l\x1b[?47hhello',
      'other character sets than were saved': 'hello\x1b7\x1b(0\x1b8\x0f',
      'a row scrolled in with a background set': 'hello\x1b[41m\x1b[2T\x1b[H',
      'an erase at the end of a full row': `${'x'.repeat(40)}\x1b[K\x1b[1;1H`,
      'a blank erased with the colors inverted': '\x1b[7m\x1b[K\x1b[0mhello',
      'a reset on the other screen': '\x1bc\x1b[?1049h\x1b[H\x1b[2Jhello',
      'the other screen entered twice': '\x1b[?1049h\x1b[H\x1b[2Jhello',
    },
    { 'the oldest way back': '\x1b[?47h\x1b[?47lhello', 'colors too many to follow': `\x1b[${'1;'.repeat(40)}4mhello` },
  ]
  for (const [start, cases] of [[ALT, other], ['', main]] as const) {
    for (const [what, said] of Object.entries(cases)) {
      const rig = new Rig()
      rig.stage.idleAfter(IDLE_MS)
      const bytes = what.startsWith('a character') ? Buffer.concat([Buffer.from(`${start}\u2744`).subarray(0, -1), Buffer.from('hi')]) : Buffer.from(`${start}${said}`)
      type(rig.bare, bytes)
      rig.stage.feed(bytes, rig.now)
      rig.tick(IDLE_MS)
      rig.tick(IDLE_MS)

      assert.equal(rig.stage.isCovered, false, what)
      rig.stage.clear()
      assert.deepEqual(apart(rig.real, rig.bare), [], what)
    }
  }

  // On the main screen the terminal keeps it all, whatever it is; but only where it has another.
  for (const [what, said] of Object.entries(other).slice(0, 7)) {
    const rig = idling(said)
    assert.equal(rig.stage.isCovered, true, what)
    rig.stage.stir()
    assert.deepEqual(apart(rig.real, rig.bare), [], what)
  }
  assert.equal(idling('hello', { hasOther: false }).stage.isCovered, false)
  assert.equal(idling(`${ALT}hello`, { hasOther: false }).stage.isCovered, true)
})

test('once the program clears the screen, what was strange on it no longer matters', () => {
  const rig = idling(`${ALT}\x1b]8;;http://example.com\x1b\\here\x1b]8;;\x1b\\ \u26a0\ufe0f`)
  assert.equal(rig.stage.isCovered, false)

  // Not before the cursor is somewhere certain again.
  rig.feed('\x1b[2Jhello')
  rig.settle()
  rig.tick(IDLE_MS)
  assert.equal(rig.stage.isCovered, false)

  rig.feed('\x1b[H\x1b[2Jhello')
  rig.settle()
  rig.tick(IDLE_MS)
  assert.equal(rig.stage.isCovered, true)
  rig.stage.stir()
  assert.deepEqual(apart(rig.real, rig.bare), [])
})

/** What a full-screen program draws: a clear, and rows of text, spaces and erased blanks in all sorts of colors. */
function drawer(roll: () => number, columns: number, rows: number): () => string {
  const pick = <Kind>(of: readonly Kind[]): Kind => of[Math.floor(roll() * of.length)] as Kind
  const inks = ['0', '1', '2', '3', '4', '5', '7', '8', '9', '53', '31', '92', '44', '103', '38;5;1', '48;5;250', '38;2;9;8;7', '48;2;1;2;3', '22', '24', '27', '39', '49']
  const texts = ['a', 'word', '  ', 'two words', '\u2500\u2500', '\u276f', '\u4e2d\u6587', '\u2705', '\x1b(0qx\x1b(B']
  const line = () => {
    let text = ''
    for (let part = Math.floor(roll() * 6); part > 0; part--) {
      // A blank is erased in a background only, or the screen would not be taken.
      text += roll() < 0.2 ? `\x1b[0;${pick(['41', '48;5;250', '0'])}m${pick(['\x1b[K', '\x1b[4X'])}` : `\x1b[${pick(inks)}m${pick(texts)}`
    }

    return text
  }

  return () => {
    let text = `\x1b]8;;\x1b\\\x1b(B\x0f\x1b[4l\x1b[?6l\x1b[r\x1b[0m\x1b[H\x1b[2J${pick(['', '\x1b[44m\x1b[2J', ''])}`
    for (let y = 1; y <= rows; y++) {
      text += roll() < 0.7 ? `\x1b[${y};${1 + Math.floor(roll() * columns * 0.5)}H${line()}` : ''
    }
    text += pick(['', `\x1b[2;${rows - 1}r`, '\x1b7', '\x1b[?25l', '\x1b[?25h'])

    // At rest somewhere, or with a wrap owed at the end of a full row.
    return `${text}\x1b[${1 + Math.floor(roll() * rows)};${pick(['1H', '5H', `1H${'x'.repeat(columns)}\x1b[31m`])}`
  }
}

test('whatever a program writes, and however the scene gives the screen back, it is as the program alone would leave it', () => {
  const taken = { normal: 0, alternate: 0 }
  for (let seed = FIRST; seed <= LAST; seed++) {
    const roll = dice(seed)
    let [columns, rows] = [24 + Math.floor(roll() * 30), 6 + Math.floor(roll() * 10)]
    const rig = new Rig({ columns, rows, before: seed % 3 === 0 ? [] : ['$ before', '$ run'] })
    rig.stage.idleAfter(IDLE_MS)
    const write = writer(roll, columns, rows)
    let draw = drawer(roll, columns, rows)
    let said = ''
    let isSpoiled = false
    for (let step = 0; step < 100; step++) {
      const piece = roll() < 0.3 ? draw() : `${write()}${write()}`
      const bytes = Buffer.from(piece)
      said += piece
      const cut = Math.floor(roll() * (bytes.length + 1))
      const wasTaken = rig.stage.isCovered
      for (const part of roll() < 0.4 ? [bytes.subarray(0, cut), bytes.subarray(cut)] : [bytes]) {
        if (part.length > 0) {
          type(rig.bare, part)
          rig.stage.feed(part, rig.now)
        }
      }
      const where = `seed ${seed}, step ${step}, after ${JSON.stringify(piece)}`
      // After a resize the emulator may give the other screen rows above it, as no terminal does, and restore the
      // cursor by them.
      isSpoiled = rig.bare.buffer.alternate.baseY > 0
      if (isSpoiled) {
        break
      }
      if (wasTaken) {
        rig.stage.release(rig.now + 100)
        assert.deepEqual(apart(rig.real, rig.bare), [], `${where}: output with the screen taken`)
      }
      rig.tick(2500)
      rig.tick(IDLE_MS)
      if (!rig.stage.isCovered) {
        continue
      }
      taken[rig.bare.buffer.active.type]++
      for (let frame = Math.floor(roll() * 3); frame > 0; frame--) {
        rig.tick()
      }
      const end = Math.floor(roll() * 8)
      if (end === 0) {
        // The next output ends it.
        continue
      }
      if (end === 1) {
        rig.stage.show(NOTHING)
        rig.stage.show({ scene: 'chatsubo', fall: 'heavy' })
      } else if (end === 2) {
        rig.stage.focus(false)
        rig.stage.focus(true)
      } else if (end === 3 && roll() < 0.3) {
        ;[columns, rows] = [24 + Math.floor(roll() * 30), 6 + Math.floor(roll() * 10)]
        rig.real.resize(columns, rows)
        rig.bare.resize(columns, rows)
        rig.stage.resize(columns, rows, rig.now)
        draw = drawer(roll, columns, rows)
      } else {
        assert.equal(rig.stage.isCovered, true)
        rig.stage.stir()
        assert.equal(rig.stage.isCovered, false)
      }
      assert.equal(rig.stage.isCovered, false)
      // A window that shrinks over the middle of a wide character leaves this emulator a half, which nothing can write.
      const odd = apart(rig.real, rig.bare).filter(place => !(end === 3 && / not \S+ 2 /.test(place)))
      assert.deepEqual(odd, [], `${where}: given back by way ${end}`)
    }
    if (!isSpoiled) {
      rig.stage.clear()
      type(rig.real, 'Zz\x1b[Kz')
      type(rig.bare, 'Zz\x1b[Kz')
      assert.deepEqual(apart(rig.real, rig.bare), [], `seed ${seed}, at the end`)
    }
    assert.equal(rig.theirs(), bytesOf(said), `seed ${seed}: the program's bytes were changed`)
    assert.equal(rig.stage.hasFailed, false, `seed ${seed}: the stage gave up`)
  }

  const seeds = LAST - FIRST + 1
  assert.ok(taken.normal > seeds * 3 && taken.alternate > seeds * 3, `taken ${JSON.stringify(taken)} times`)
})
