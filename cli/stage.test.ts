import assert from 'node:assert/strict'
import { test } from 'node:test'

import { NOTHING } from '../adapters/claude-code/hooks/lib/showing.ts'
import { Rig, picture, screen, type } from './rig.ts'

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
