import { expect, mock, test } from 'claude-code/testing'
import type { On } from 'claude-code'

import { NAMES, SCENES } from './scenes.ts'
import type { SceneName } from './scenes.ts'
import { eyesAt } from './scenes/swamp/reeds.ts'

const UNDERLAY = {
  plugin: 'clint',
  component: 'Underlay',
  surface: 'terminal',
  props: { columns: 80, rows: 24, isWorking: false, view: {} },
} as const
const BAND = {
  plugin: 'clint',
  component: 'AbovePrompt',
  surface: 'terminal',
  props: {
    hasSurvey: false,
    isCollapsed: false,
    isWorking: false,
    maxRows: 12,
    bodyColumns: 75,
    scroll: { offset: 0, bodyRows: 12 },
    view: {},
  },
} as const
const SPINNER = {
  plugin: 'clint',
  component: 'Spinner',
  surface: 'terminal',
  props: { word: 'Sauteing', message: null, suffix: '\u2026', mode: 'thinking' },
} as const
const DONE = {
  plugin: 'clint',
  component: 'TurnDuration',
  surface: 'terminal',
  props: { word: 'Baked', durationMs: 3000 },
} as const
/** A scene that has words. */
const SPOKEN = NAMES.find(name => SCENES[name].doing.length > 0) as SceneName
const START = { cwd: '/', surface: 'terminal', isInteractive: true } as const
const WINDOW = { columns: 80, rows: 24 } as const

const FLAKE = /['\u00b7.*\u2745\u2746\u273b]/
const DROP = /[\u2575\u2577\u2502]/
const STATIC = /[\u00b7\u2591]/

/**
 * Each hook here stands for the engine beneath the mod. It answers with the
 * clock it keeps, and notes each command the mod registers in `registered`.
 */
function engine(
  on: On,
  stored?: Record<string, unknown>,
  registered: string[] = [],
  env: Record<string, string> = {},
) {
  const clock = mock.clock(on)
  mock.store(on, stored)
  mock.env(on, env)
  on('command.register', (_, e) => {
    registered.push(e.name)

    return { value: { command: e.name } }
  })
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('ui.render', ($, e) => {
    const { Text } = $.ui.resolve(e)
    const hasWord = e.component === 'Spinner' || e.component === 'TurnDuration'

    return <Text>{hasWord ? e.props.word : 'engine'}</Text>
  })

  return clock
}

/** `/clint <args>` as the person typing it. */
function typed(args = '', isFullscreen = true) {
  return {
    command: 'clint',
    args,
    origin: { kind: 'composer' },
    presentation: { isFullscreen, columns: 80 },
  } as const
}

/** Every word a drawing shows, in the order written. */
function textOf(node: unknown): string {
  if (typeof node === 'string') {
    return node
  }
  if (Array.isArray(node)) {
    return node.map(textOf).join('')
  }
  if (node && typeof node === 'object' && 'children' in node) {
    return textOf(node.children)
  }

  return ''
}

/** Claude Code's `/config`, with this theme set in it; what the person then picks there is kept. */
function themed(on: On, theme: string) {
  on('config.list', () => ({
    value: [
      {
        key: 'theme',
        label: 'Theme',
        kind: 'choice',
        value: theme,
        provider: { plugin: 'engine', tier: 'core' },
        isLocked: false,
      },
    ],
  }))
  on('config.set', (_, e) => {
    theme = String(e.value)

    return { value: e.value }
  })
}

/** The person picking a theme in `/config`. */
function picked(value: string) {
  return {
    key: 'theme',
    value,
    previous: 'dark',
    provider: { plugin: 'engine', tier: 'core' },
    origin: { kind: 'composer' },
  } as const
}

/** Every color a drawing names. */
function colorsIn(node: unknown): Set<string> {
  return new Set([...JSON.stringify(node).matchAll(/"color":"([^"]+)"/g)].map(([, color]) => color ?? ''))
}

test('/clint says what is showing and what there is', async ($, on) => {
  engine(on)
  await $.session.start(START)

  const { text } = await $.command.run(typed())
  expect(text).toMatch(/^Scene: off\./)
  for (const name of NAMES) {
    expect(text).toContain(`  ${name}: ${SCENES[name].about}`)
  }
  expect(text).toContain(`Usage: /clint scene [${NAMES.join('|')}|next|auto|off] [light|normal|heavy|storm]`)
  expect(text).toContain('/clint words [on|off]')
  expect(text).not.toContain('Words:')

  // Before any scene is asked for, the engine draws alone.
  const bare = await $.ui.mount(UNDERLAY)
  expect(await bare.find({ type: 'Client' })).toBeUndefined()
  expect((await bare.find({ type: 'Text' }))?.text).toBe('engine')
  await bare.unmount()
})

test('/clint scene switches the scene and sets how thick it falls', async ($, on) => {
  engine(on)
  await $.session.start(START)

  expect((await $.command.run(typed('scene chatsubo heavy'))).text).toBe(
    'Scene: chatsubo. Fall: heavy.',
  )
  const rain = await $.ui.mount(UNDERLAY)
  expect((await rain.find({ type: 'Client' }))?.props.key).toBe('chatsubo')
  expect((await rain.find({ type: 'Client' }))?.props.props).toEqual({
    scene: 'chatsubo',
    fall: 'heavy',
    isDark: true,
    isWorking: false,
  })
  await rain.unmount()

  // A fall alone keeps the scene, and a scene alone keeps the fall.
  expect((await $.command.run(typed('scene light'))).text).toBe(
    'Scene: chatsubo. Fall: light.',
  )
  expect((await $.command.run(typed('scene xmas'))).text).toBe('Scene: xmas. Fall: light.')
  const snow = await $.ui.mount(UNDERLAY)
  expect((await snow.find({ type: 'Client' }))?.props.props).toEqual({
    scene: 'xmas',
    fall: 'light',
    isDark: true,
    isWorking: false,
  })
  await snow.unmount()

  expect((await $.command.run(typed('scene off'))).text).toBe('Scene: off.')
  const off = await $.ui.mount(UNDERLAY)
  expect(await off.find({ type: 'Client' })).toBeUndefined()
  await off.unmount()
  expect((await $.command.run(typed('scene heavy'))).text).toBe(
    'Scene: off. Fall: heavy.',
  )

  // Outside the fullscreen layout the backdrop is not raised, and the answer says so.
  expect((await $.command.run(typed('scene winter', false))).text).toMatch(
    /^Scene: winter\. Fall: heavy\. Its backdrop shows in the fullscreen layout only/,
  )

  // As on every other host, the word `scene` may be left out.
  expect((await $.command.run(typed('chatsubo light'))).text).toBe(
    'Scene: chatsubo. Fall: light.',
  )

  for (const wrong of ['scene blizzard', 'scene xmas winter', 'scene heavy light', 'dance']) {
    expect((await $.command.run(typed(wrong))).text).toMatch(/^Usage:/)
  }
})

test('auto shows the scene that is due, and changes by itself when the hour comes', async ($, on) => {
  const clock = engine(on, { scene: 'auto' })
  await clock.set(new Date(2028, 2, 3, 19, 58).getTime())
  await $.session.start(START)
  const backdrop = await $.ui.mount(UNDERLAY)
  const band = await $.ui.mount(BAND)
  const shown = async () => (await backdrop.find({ type: 'Client' }))?.props.key

  expect(await shown()).toBe('winter')
  expect(await band.find({ type: 'Client' })).toBeUndefined()
  const { text } = await $.command.run(typed())
  expect(text).toMatch(/^Scene: auto, now winter\. Fall: normal\.\nBy the date and the hour: xmas from 1 December/)

  await clock.advance(150_000)
  expect(await shown()).toBe('chatsubo')
  expect((await band.find({ type: 'Client' }))?.props.key).toBe('chatsubo')
  await backdrop.unmount()
  await band.unmount()

  // The scene that shows can be picked by its name, and `off` turns it off, picked or not.
  expect((await $.command.run(typed('chatsubo'))).text).toBe('Scene: chatsubo. Fall: normal.')
  expect((await $.command.run(typed('scene auto light'))).text).toBe('Scene: auto, now chatsubo. Fall: light.')
  // From auto, the next scene is the one after the scene that is due.
  const after = NAMES[NAMES.indexOf('chatsubo') + 1]
  expect((await $.command.run(typed('next'))).text).toBe(`Scene: ${after}. Fall: light.`)
  expect((await $.command.run(typed('off'))).text).toBe('Scene: off.')
})

test('/clint next goes through the scenes in turn, round the end, and shows each', async ($, on) => {
  engine(on)
  await $.session.start(START)

  // With no scene showing, the next is the first.
  for (const name of [...NAMES, NAMES[0]]) {
    expect((await $.command.run(typed('next'))).text).toBe(`Scene: ${name}. Fall: normal.`)
    const backdrop = await $.ui.mount(UNDERLAY)
    expect((await backdrop.find({ type: 'Client' }))?.props.key).toBe(name)
    await backdrop.unmount()
  }
  expect((await $.command.run(typed('scene next heavy'))).text).toBe(`Scene: ${NAMES[1]}. Fall: heavy.`)
  expect((await $.command.run(typed('next xmas'))).text).toMatch(/^Usage:/)
})

test('a session opens on the scene and the fall the last one left', async ($, on) => {
  engine(on, { scene: 'chatsubo', fall: 'heavy' })
  await $.session.start(START)

  const rain = await $.ui.mount(UNDERLAY)
  expect((await rain.find({ type: 'Client' }))?.props.props).toEqual({
    scene: 'chatsubo',
    fall: 'heavy',
    isDark: true,
    isWorking: false,
  })
  await rain.unmount()
  const sign = await $.ui.mount(BAND)
  expect((await sign.find({ type: 'Client' }))?.props.props).toEqual({ scene: 'chatsubo' })
  await sign.unmount()
})

/** The files the engine finds, by path: the rest are missing. */
function files(on: On, found: Record<string, string>) {
  on('fs.read', (_, e) => {
    const text = found[e.path]
    if (text === undefined) {
      throw new Error(`ENOENT: ${e.path}`)
    }

    return { value: text }
  })
}

/** Every toast the engine is asked for, as it was asked. */
function toasted(on: On): { text: string; timeoutMs?: number }[] {
  const toasts: { text: string; timeoutMs?: number }[] = []
  on('ui.toast', (_, { text, timeoutMs }) => {
    toasts.push({ text, ...(timeoutMs === undefined ? {} : { timeoutMs }) })

    return { value: undefined }
  })

  return toasts
}

const HINT = { text: 'Pick a scene: /clint xmas, or /clint for the list.', timeoutMs: 10_000 }

test('with no scene of its own ever kept, the first session takes the scene the clint command keeps, once', async ($, on) => {
  const found = { '/home/me/.config/clint/state.json': JSON.stringify({ scene: 'chatsubo', fall: 'heavy', idle: 5 }) }
  engine(on, undefined, [], { HOME: '/home/me' })
  files(on, found)
  const toasts = toasted(on)
  await $.session.start(START)

  expect((await $.command.run(typed())).text).toMatch(/^Scene: chatsubo\. Fall: heavy\./)
  const sign = await $.ui.mount(BAND)
  expect((await sign.find({ type: 'Client' }))?.props.props).toEqual({ scene: 'chatsubo' })
  await sign.unmount()
  // It starts with a scene, so there is nothing to tell.
  expect(toasts).toEqual([])

  // From then on the scene is its own: what the command keeps later is not looked at.
  found['/home/me/.config/clint/state.json'] = JSON.stringify({ scene: 'xmas', fall: 'light' })
  await $.session.start(START)
  expect((await $.command.run(typed())).text).toMatch(/^Scene: chatsubo\. Fall: heavy\./)
})

test('the command’s file is looked for where XDG_CONFIG_HOME says, and a scene of the plugin’s own stands before it', async ($, on) => {
  engine(on, undefined, [], { HOME: '/home/me', XDG_CONFIG_HOME: '/elsewhere' })
  files(on, {
    '/home/me/.config/clint/state.json': JSON.stringify({ scene: 'xmas', fall: 'light' }),
    '/elsewhere/clint/state.json': JSON.stringify({ scene: 'auto', fall: 'normal' }),
  })
  await $.session.start(START)
  expect((await $.command.run(typed())).text).toMatch(/^Scene: auto, now \w+\. Fall: normal\./)
})

test('a plugin that kept no scene on purpose keeps to it, whatever the command keeps', async ($, on) => {
  engine(on, { scene: 'off' }, [], { HOME: '/home/me' })
  files(on, { '/home/me/.config/clint/state.json': JSON.stringify({ scene: 'xmas', fall: 'light' }) })
  const toasts = toasted(on)
  await $.session.start(START)

  expect((await $.command.run(typed())).text).toMatch(/^Scene: off\./)
  expect(toasts).toEqual([])
})

test('where no scene was ever picked, the first session says once how to pick one', async ($, on) => {
  engine(on, undefined, [], { HOME: '/home/me' })
  // The command keeps no scene either: declined, as at a first `clint wrap`.
  files(on, { '/home/me/.config/clint/state.json': JSON.stringify({ scene: 'off', fall: 'normal' }) })
  const toasts = toasted(on)
  await $.session.start(START)

  expect(toasts).toEqual([HINT])
  expect((await $.command.run(typed())).text).toMatch(/^Scene: off\./)
  // Once: not in the next session, and not when the plugin is loaded again.
  await $.session.start(START)
  expect(toasts).toEqual([HINT])
})

test('the hint is for a person at a terminal: not for a session that nobody watches, nor on another surface', async ($, on) => {
  engine(on)
  const toasts = toasted(on)
  await $.session.start({ ...START, isInteractive: false })
  await $.session.start({ ...START, surface: 'desktop' })
  expect(toasts).toEqual([])

  // It was not used up: the first session with a person at it says it.
  await $.session.start(START)
  expect(toasts).toEqual([HINT])
})

test('a Claude Code that cannot say the hint starts the session all the same', async ($, on) => {
  const registered: string[] = []
  engine(on, undefined, registered)
  on('ui.toast', () => {
    throw new Error('no such call')
  })
  await $.session.start(START)

  expect(registered).toEqual(['clint'])
  expect((await $.command.run(typed('xmas'))).text).toBe('Scene: xmas. Fall: normal.')
})

test('a kept scene that is not in the list reads as off, and the fall kept with it stays', async ($, on) => {
  // What a session leaves when its scene has since been taken away, or the file was written by hand.
  engine(on, { scene: 'tokyo', fall: 'heavy' })
  await $.session.start(START)

  expect((await $.command.run(typed())).text).toMatch(/^Scene: off\./)
  for (const site of [UNDERLAY, BAND, SPINNER]) {
    const ui = await $.ui.mount(site)
    expect(await ui.find({ type: 'Client' })).toBeUndefined()
    expect((await ui.find({ type: 'Text' }))?.text).toBe(site === SPINNER ? 'Sauteing' : 'engine')
    await ui.unmount()
  }
  expect((await $.command.run(typed('scene xmas'))).text).toBe('Scene: xmas. Fall: heavy.')
})

test('/clint is the only command the plugin adds', async ($, on) => {
  const registered: string[] = []
  engine(on, undefined, registered)
  await $.session.start(START)

  expect(registered).toEqual(['clint'])
})

test('every scene in the list has its backdrop and, where it has one, its strip', async ($, on) => {
  engine(on)
  await $.session.start(START)

  // No scene is named here: one that is added to the list is held to this as it stands.
  for (const name of NAMES) {
    expect((await $.command.run(typed(`scene ${name}`))).text).toBe(`Scene: ${name}. Fall: normal.`)
    const backdrop = await $.ui.mount(UNDERLAY)
    expect((await backdrop.find({ type: 'Client' }))?.props.key).toBe(name)
    await backdrop.resize({ ...WINDOW, in: name })
    const drawn = (await backdrop.drawn({ in: name })) as { children?: unknown[] }
    expect(drawn.children).toHaveLength(WINDOW.rows)
    await backdrop.unmount()

    const band = await $.ui.mount(BAND)
    const strip = await band.find({ type: 'Client' })
    expect(strip?.props.height).toBe(SCENES[name].strip?.rows)
    if (strip) {
      await band.resize({ columns: BAND.props.bodyColumns, rows: SCENES[name].strip?.rows ?? 0, in: name })
      expect(textOf(await band.drawn({ in: name })).trim()).not.toBe('')
    }
    await band.unmount()
  }
})

test('on a light theme every scene is drawn in its colors for one', async ($, on) => {
  engine(on)
  themed(on, 'light')
  await $.session.start(START)

  for (const name of NAMES) {
    const { inks, lightInks, themeInks } = SCENES[name].backdrop
    await $.command.run(typed(`scene ${name}`))
    const ui = await $.ui.mount(UNDERLAY)
    await ui.resize({ ...WINDOW, in: name })
    // A scene that takes the theme's own names for its colors follows it with those.
    const wanted = new Set(themeInks ?? lightInks ?? inks)
    const drawn = colorsIn(await ui.drawn({ in: name }))
    expect(drawn.size).toBeGreaterThan(1)
    expect([...drawn].filter(color => !wanted.has(color))).toEqual([])
    await ui.unmount()
  }
})

test('the scene follows a theme picked while it shows', async ($, on) => {
  engine(on, { scene: 'chatsubo' })
  themed(on, 'dark-daltonized')
  await $.session.start(START)
  const ui = await $.ui.mount(UNDERLAY)
  await ui.resize({ ...WINDOW, in: 'chatsubo' })
  const { inks, lightInks = [] } = SCENES.chatsubo.backdrop
  const isDrawnIn = async (colors: readonly string[]) =>
    [...colorsIn(await ui.drawn({ in: 'chatsubo' }))].every(color => colors.includes(color))

  expect(await isDrawnIn(inks)).toBe(true)
  await $.config.set(picked('light-ansi'))
  expect(await isDrawnIn(lightInks)).toBe(true)
  await $.config.set(picked('dark'))
  expect(await isDrawnIn(inks)).toBe(true)
  await ui.unmount()
})

test('where Claude Code follows the terminal, the environment says what that is', async ($, on) => {
  engine(on, { scene: 'chatsubo' }, [], { COLORFGBG: '0;15' })
  themed(on, 'auto')
  await $.session.start(START)
  const isDark = async () => {
    const ui = await $.ui.mount(UNDERLAY)
    const props = (await ui.find({ type: 'Client' }))?.props.props as { isDark: boolean }
    await ui.unmount()

    return props.isDark
  }

  expect(await isDark()).toBe(false)
  await $.config.set(picked('dark'))
  expect(await isDark()).toBe(true)
  await $.config.set(picked('auto'))
  expect(await isDark()).toBe(false)
})

test('under reduced motion no scene moves: its backdrop is not drawn, and its strip is held still', async ($, on) => {
  engine(on)
  await $.session.start(START)

  // The two clients draw every scene, so each scene in the list is held to this.
  for (const name of NAMES) {
    await $.command.run(typed(`scene ${name}`))
    const backdrop = await $.ui.mount(UNDERLAY)
    await backdrop.resize({ ...WINDOW, in: name })
    expect(textOf(await backdrop.drawn({ in: name })).trim()).not.toBe('')
    await backdrop.setMotionReduced(true)
    expect(textOf(await backdrop.drawn({ in: name }))).toBe('')
    await backdrop.advance(5000)
    expect(textOf(await backdrop.drawn({ in: name }))).toBe('')
    await backdrop.setMotionReduced(false)
    expect(textOf(await backdrop.drawn({ in: name })).trim()).not.toBe('')
    await backdrop.unmount()

    const rows = SCENES[name].strip?.rows
    if (rows === undefined) {
      continue
    }
    const band = await $.ui.mount(BAND)
    await band.resize({ columns: BAND.props.bodyColumns, rows, in: name })
    const frame = async () => JSON.stringify(await band.drawn({ in: name }))
    await band.setMotionReduced(true)
    const still = await frame()
    expect(textOf(await band.drawn({ in: name })).trim()).not.toBe('')
    // At rest it is one drawing, however long the strip had run before.
    await band.setMotionReduced(false)
    await band.advance(3200)
    await band.setMotionReduced(true)
    expect(await frame()).toBe(still)
    await band.advance(5000)
    expect(await frame()).toBe(still)
    await band.unmount()
  }
})

test('a scene that is switched to starts from its own beginning', async ($, on) => {
  engine(on, { scene: 'xmas' })
  await $.session.start(START)
  const ui = await $.ui.mount(UNDERLAY)
  await ui.resize({ ...WINDOW, in: 'xmas' })
  await ui.advance(150_000)

  // Two and a half minutes in, winter is in its first rain. It opens on snow all the same,
  // however long the scene before it ran: each scene keeps a clock of its own.
  await $.command.run(typed('winter'))
  await ui.resize({ ...WINDOW, in: 'winter' })
  expect(JSON.stringify(await ui.drawn({ in: 'winter' }))).not.toMatch(DROP)
  await ui.advance(150_000)
  expect(JSON.stringify(await ui.drawn({ in: 'winter' }))).toMatch(DROP)
  await ui.unmount()
})

test('a scene the engine stopped drawing is back once it is turned off and on again', async ($, on) => {
  engine(on, { scene: 'xmas' })
  await $.session.start(START)

  for (const [site, size, tooLarge] of [
    [UNDERLAY, WINDOW, { columns: 1, rows: 30_000 }],
    [BAND, { columns: 75, rows: 2 }, { columns: 1_000_000, rows: 2 }],
  ] as const) {
    const ui = await $.ui.mount(site)
    const key = async () => String((await ui.find({ type: 'Client' }))?.props.key)
    const old = await key()
    // The engine drops a client on one bad call, such as one that a stalled computer
    // holds past its second. A test cannot stall it: a drawing past the engine's bounds is dropped alike.
    await ui.resize({ ...tooLarge, in: old }).catch(() => undefined)
    await ui.resize({ ...size, in: old }).catch(() => undefined)
    expect(await ui.drawn({ in: old }).then(() => 'drawn', () => 'dropped')).toBe('dropped')

    await $.command.run(typed('off'))
    await $.command.run(typed('xmas'))
    const now = await key()
    await ui.resize({ ...size, in: now })
    expect(textOf(await ui.drawn({ in: now })).trim()).not.toBe('')
    await ui.unmount()
  }
})

test('xmas hangs its lights above the prompt, and they twinkle', async ($, on) => {
  engine(on, { scene: 'xmas' })
  await $.session.start(START)
  const ui = await $.ui.mount(BAND)
  await ui.resize({ columns: 75, rows: 2, in: 'xmas' })
  const frame = async () => JSON.stringify(await ui.drawn({ in: 'xmas' }))

  const first = await frame()
  // One bulb for each whole sag of six columns.
  expect(first.match(/\u25cf/g)).toHaveLength(12)
  await ui.advance(2000)
  expect(await frame()).not.toBe(first)

  await ui.setWindowFocused(false)
  const resting = await frame()
  await ui.advance(5000)
  expect(await frame()).toBe(resting)
  await ui.unmount()
})

test('xmas snows, rests in the background, and never turns to rain', async ($, on) => {
  engine(on, { scene: 'xmas' })
  await $.session.start(START)
  const ui = await $.ui.mount(UNDERLAY)
  await ui.resize({ ...WINDOW, in: 'xmas' })
  const frame = async () => JSON.stringify(await ui.drawn({ in: 'xmas' }))

  const first = await frame()
  expect(first).toMatch(FLAKE)
  expect(first).toMatch(/[\u2745\u2746]/)
  // One row of text a row of the window.
  const rows = (await ui.drawn({ in: 'xmas' })) as { children?: unknown[] }
  expect(rows.children).toHaveLength(24)
  await ui.advance(1000)
  expect(await frame()).not.toBe(first)

  await ui.setWindowFocused(false)
  const resting = await frame()
  await ui.advance(5000)
  expect(await frame()).toBe(resting)
  await ui.setWindowFocused(true)

  for (let minute = 0; minute < 10; minute++) {
    await ui.advance(60_000)
    expect(await frame()).not.toMatch(DROP)
  }
  await ui.unmount()
})

test('winter is snow that turns to rain and back, with no lights', async ($, on) => {
  engine(on, { scene: 'winter' })
  await $.session.start(START)
  const ui = await $.ui.mount(UNDERLAY)
  await ui.resize({ ...WINDOW, in: 'winter' })
  const frame = async () => JSON.stringify(await ui.drawn({ in: 'winter' }))

  // It opens on snow.
  expect(await frame()).toMatch(/[\u2745\u2746]/)
  expect(await frame()).not.toMatch(DROP)
  const minutes: string[] = []
  for (let minute = 0; minute < 12; minute++) {
    await ui.advance(60_000)
    const now = await frame()
    minutes.push(DROP.test(now) ? 'rain' : 'snow')
  }
  expect(minutes).toContain('rain')
  expect(minutes.lastIndexOf('snow')).toBeGreaterThan(minutes.indexOf('rain'))
  await ui.unmount()

  const band = await $.ui.mount(BAND)
  expect(await band.find({ type: 'Client' })).toBeUndefined()
  await band.unmount()
})

test('chatsubo rains, with static rolling down as it tunes in', async ($, on) => {
  engine(on, { scene: 'chatsubo' })
  await $.session.start(START)
  const ui = await $.ui.mount(UNDERLAY)
  await ui.resize({ ...WINDOW, in: 'chatsubo' })
  const frame = async () => JSON.stringify(await ui.drawn({ in: 'chatsubo' }))

  const first = await frame()
  expect(first).toMatch(DROP)
  expect(first).toMatch(STATIC)
  const rows = (await ui.drawn({ in: 'chatsubo' })) as { children?: unknown[] }
  expect(rows.children).toHaveLength(24)

  // The band has left the foot of the window, and the rain goes on.
  await ui.advance(5000)
  const later = await frame()
  expect(later).toMatch(DROP)
  expect(later).not.toMatch(STATIC)
  await ui.advance(1000)
  expect(await frame()).not.toBe(later)

  await ui.setWindowFocused(false)
  const resting = await frame()
  await ui.advance(5000)
  expect(await frame()).toBe(resting)
  await ui.unmount()
})

test('light rain has no static', async ($, on) => {
  engine(on, { scene: 'chatsubo', fall: 'light' })
  await $.session.start(START)
  const ui = await $.ui.mount(UNDERLAY)
  await ui.resize({ ...WINDOW, in: 'chatsubo' })

  const first = JSON.stringify(await ui.drawn({ in: 'chatsubo' }))
  expect(first).toMatch(DROP)
  expect(first).not.toMatch(STATIC)
  await ui.unmount()
})

test('a scene falls heavier while a turn runs, and eases there and back', async ($, on) => {
  engine(on, { scene: 'xmas' })
  await $.session.start(START)
  const ui = await $.ui.mount(UNDERLAY)
  await ui.resize({ ...WINDOW, in: 'xmas' })
  const flakes = async () => textOf(await ui.drawn({ in: 'xmas' })).replace(/\s/g, '').length
  const turn = (isWorking: boolean) => ui.redraw({ ...UNDERLAY.props, isWorking })

  const calm = await flakes()
  await turn(true)
  // Nothing has moved yet, so nothing more falls yet.
  expect(await flakes()).toBe(calm)
  const seen: number[] = []
  for (let frame = 0; frame < 25; frame++) {
    await ui.advance(100)
    seen.push(await flakes())
  }
  // One or two flakes come with a frame, and one or two may hide behind another.
  expect(Math.max(...seen.map((count, at) => Math.abs(count - (seen[at - 1] ?? calm))))).toBeLessThan(5)
  const busy = await flakes()
  expect(busy).toBeGreaterThan(calm * 1.4)

  await turn(false)
  expect(await flakes()).toBe(busy)
  await ui.advance(3000)
  expect(await flakes()).toBeLessThan(calm * 1.2)
  await ui.unmount()
})

test('a turn thins no fall: in a window too large for more, the most that fits stays', async ($, on) => {
  engine(on, { scene: 'chatsubo', fall: 'heavy' })
  await $.session.start(START)
  const ui = await $.ui.mount(UNDERLAY)
  await ui.resize({ columns: 300, rows: 80, in: 'chatsubo' })
  const drops = async () => textOf(await ui.drawn({ in: 'chatsubo' })).replace(/\s/g, '').length

  await ui.advance(10_000)
  const calm = await drops()
  await ui.redraw({ ...UNDERLAY.props, isWorking: true })
  await ui.advance(3000)
  expect(await drops()).toBeGreaterThan(calm)
  expect(JSON.stringify(await ui.drawn({ in: 'chatsubo' })).length).toBeLessThan(100_000)
  await ui.unmount()
})

// Seconds in, by when a band or a beam that comes and goes has come. In halves, since a test has five seconds.
for (const name of NAMES) {
  for (const from of [0, 4]) {
    test(`a storm of ${name} in a very large window still fits one drawing, from second ${from}`, async ($, on) => {
      engine(on, { scene: name, fall: 'storm' })
      await $.session.start(START)
      const ui = await $.ui.mount(UNDERLAY)
      await ui.resize({ ...WINDOW, in: name })
      await ui.advance(from * 1000)
      for (let second = from; second < from + 4; second++) {
        await ui.resize({ columns: 500, rows: 200, in: name })
        const drawn = await ui.drawn({ in: name })
        expect(textOf(drawn).trim()).not.toBe('')
        expect(JSON.stringify(drawn).length).toBeLessThan(100_000)
        // The time between goes by in a small window, where its frames cost little.
        await ui.resize({ ...WINDOW, in: name })
        await ui.advance(1000)
      }
      await ui.unmount()
    })
  }
}

test('chatsubo lights its sign above the prompt, and the sign flickers', async ($, on) => {
  engine(on, { scene: 'chatsubo' })
  await $.session.start(START)
  const ui = await $.ui.mount(BAND)
  await ui.resize({ columns: 75, rows: 2, in: 'chatsubo' })
  const frame = async () => JSON.stringify(await ui.drawn({ in: 'chatsubo' }))

  const first = await frame()
  const words = textOf(await ui.drawn({ in: 'chatsubo' }))
  expect(words).toContain('C H A T S U B O')
  expect(words).toContain('B A R')
  expect(words).toContain('OPEN')
  // OPEN goes out together about every four seconds.
  await ui.advance(3200)
  expect(await frame()).not.toBe(first)

  await ui.setWindowFocused(false)
  const resting = await frame()
  await ui.advance(5000)
  expect(await frame()).toBe(resting)

  // Too narrow for any word of it to read, it draws nothing.
  await ui.resize({ columns: 8, rows: 2, in: 'chatsubo' })
  expect(textOf(await ui.drawn({ in: 'chatsubo' }))).toBe('')
  await ui.unmount()
})

test('inferno is hot at the foot of the window and grey at the top, over a bed of coals', async ($, on) => {
  engine(on, { scene: 'inferno', fall: 'heavy' })
  await $.session.start(START)
  const ui = await $.ui.mount(UNDERLAY)
  await ui.resize({ ...WINDOW, in: 'inferno' })
  const hot = /#c4551f|#ffb347/
  let isHotBelow = false
  for (let second = 0; second < 30; second++) {
    const { children = [] } = (await ui.drawn({ in: 'inferno' })) as { children?: unknown[] }
    expect(JSON.stringify(children.slice(0, 6))).not.toMatch(hot)
    isHotBelow ||= hot.test(JSON.stringify(children.slice(12)))
    await ui.advance(1000)
  }
  expect(isHotBelow).toBe(true)
  await ui.unmount()

  const band = await $.ui.mount(BAND)
  await band.resize({ columns: 75, rows: 1, in: 'inferno' })
  const first = await band.drawn({ in: 'inferno' })
  expect(textOf(first)).toMatch(/^[\u2581\u2582\u2583\u2584]{75}$/)
  await band.advance(5000)
  expect(JSON.stringify(await band.drawn({ in: 'inferno' }))).not.toBe(JSON.stringify(first))
  await band.unmount()
})

test('swamp has wisps of every color over water that ripples, and eyes that come up seldom and blink', async ($, on) => {
  engine(on, { scene: 'swamp' })
  await $.session.start(START)
  const ui = await $.ui.mount(UNDERLAY)
  await ui.resize({ ...WINDOW, in: 'swamp' })
  // A bright wisp of each color, green, blue, violet and bone, and a firefly's amber.
  const pale = ['#b6f0c6', '#b2daff', '#d3c3ff', '#eeeada', '#d8b548']
  const seen = new Set<string>()
  for (let second = 0; second < 90; second++) {
    const drawn = await ui.drawn({ in: 'swamp' })
    expect(textOf(drawn)).toMatch(/^[\u00b7\u2022\u25cf ]+$/)
    pale.filter(ink => JSON.stringify(drawn).includes(ink)).forEach(ink => seen.add(ink))
    await ui.advance(1000)
  }
  expect([...seen].sort()).toEqual([...pale].sort())
  await ui.unmount()

  const band = await $.ui.mount(BAND)
  await band.resize({ columns: 75, rows: 2, in: 'swamp' })
  const water = async () => textOf(await band.drawn({ in: 'swamp' })).replace(/[^\u2800-\u28ff]/g, '')
  const before = await water()
  expect(before.length).toBeGreaterThan(75)
  await band.advance(1000)
  expect(await water()).not.toBe(before)
  await band.unmount()

  // An hour of the eyes, by steps that no blink falls between.
  let looks = 0
  let last = ''
  const looked = new Set<string>()
  for (let ms = 0; ms < 3_600_000; ms += 400) {
    const eyes = eyesAt(75, ms)?.glyph ?? ''
    looks += eyes !== '' && last === '' ? 1 : 0
    last = eyes
    looked.add(eyes)
  }
  expect([...looked].sort()).toEqual(['', '-', '.', 'o'])
  expect(looks).toBeGreaterThan(5)
  expect(looks).toBeLessThan(41)
})

test('construct rains green glyphs, with a bright head to a trail that fades behind it', async ($, on) => {
  engine(on, { scene: 'construct' })
  await $.session.start(START)
  const ui = await $.ui.mount(UNDERLAY)
  await ui.resize({ ...WINDOW, in: 'construct' })
  const first = await ui.drawn({ in: 'construct' })
  expect(textOf(first)).toMatch(/^[\uff66-\uff9d\d ]+$/)
  // Head to end: the end is in the row's own color.
  expect([...colorsIn(first)].sort()).toEqual(['#0d4a22', '#14752f', '#25b84a', '#6dff8f', '#e6ffec'])
  await ui.advance(1000)
  expect(textOf(await ui.drawn({ in: 'construct' }))).not.toBe(textOf(first))
  await ui.unmount()

  const band = await $.ui.mount(BAND)
  expect(await band.find({ type: 'Client' })).toBeUndefined()
  await band.unmount()
})

test('a storm falls many times thicker than heavy', async ($, on) => {
  engine(on, { scene: 'xmas', fall: 'heavy' })
  await $.session.start(START)
  const ui = await $.ui.mount(UNDERLAY)
  await ui.resize({ ...WINDOW, in: 'xmas' })
  const flakes = async () => textOf(await ui.drawn({ in: 'xmas' })).replace(/\s/g, '').length

  const heavy = await flakes()
  expect((await $.command.run(typed('storm'))).text).toBe('Scene: xmas. Fall: storm.')
  await ui.redraw(UNDERLAY.props)
  expect(await flakes()).toBeGreaterThan(heavy * 5)
  await ui.unmount()
})

test('each scene gives the spinner and the finished turn its own words', async ($, on) => {
  engine(on)
  await $.session.start(START)
  const wordOf = async (site: typeof SPINNER | typeof DONE) => {
    const ui = await $.ui.mount(site)
    const text = (await ui.find({ type: 'Text' }))?.text
    await ui.unmount()

    return text
  }

  expect(await wordOf(SPINNER)).toBe('Sauteing')
  expect(await wordOf(DONE)).toBe('Baked')
  for (const name of NAMES) {
    const { doing, done } = SCENES[name]
    await $.command.run(typed(`scene ${name}`))
    // A scene with no words of its own leaves the engine's.
    expect(doing.length > 0 ? doing : ['Sauteing']).toContain(await wordOf(SPINNER))
    expect(done.length > 0 ? done : ['Baked']).toContain(await wordOf(DONE))
  }
})

test('a turn that runs long moves the spinner on a word, and a finished line keeps its own', async ($, on) => {
  const clock = engine(on, { scene: 'chatsubo' })
  await $.session.start(START)
  const spinner = await $.ui.mount(SPINNER)
  const done = await $.ui.mount(DONE)
  const said = async () => (await spinner.find({ type: 'Text' }))?.text
  const closed = async () => (await done.find({ type: 'Text' }))?.text

  const first = await said()
  const ended = await closed()
  await clock.advance(29_000)
  expect(await said()).toBe(first)
  await clock.advance(1000)
  const second = await said()
  expect(second).not.toBe(first)
  expect(SCENES.chatsubo.doing).toContain(second)
  await clock.advance(30_000)
  expect(await said()).not.toBe(second)
  expect(await closed()).toBe(ended)
  await spinner.unmount()
  await done.unmount()

  // With no scene showing the engine's own word stands, however long the turn.
  await $.command.run(typed('scene off'))
  const plain = await $.ui.mount(SPINNER)
  await clock.advance(120_000)
  expect((await plain.find({ type: 'Text' }))?.text).toBe('Sauteing')
  await plain.unmount()
})

test('with the words off Claude Code keeps its own, and the scene stays, whichever it is', async ($, on) => {
  // Before the engine's own store, which answers and passes nothing on.
  const kept: unknown[] = []
  on('store.set', { key: 'words' }, (_, e, next) => {
    kept.push(e.value)

    return next(e)
  })
  const clock = engine(on)
  await $.session.start(START)
  const spinner = await $.ui.mount(SPINNER)
  const done = await $.ui.mount(DONE)
  const said = async () => [(await spinner.find({ type: 'Text' }))?.text, (await done.find({ type: 'Text' }))?.text]

  expect((await $.command.run(typed('words'))).text).toBe('Words: on.\nUsage: /clint words [on|off]')
  expect((await $.command.run(typed('words off'))).text).toBe('Words: off. The program keeps its own.')
  expect((await $.command.run(typed('words'))).text).toMatch(/^Words: off\./)
  // Kept for the next session, beside the scene and not in it.
  expect(kept).toEqual(['off'])
  expect((await $.command.run(typed())).text).toMatch(/^Scene: off\.\nWords: off\./)

  // Through every scene, `auto`, and off and on again: no word of a scene's, and all of its drawings.
  for (const choice of [...NAMES, 'auto', 'off', ...NAMES]) {
    await $.command.run(typed(`scene ${choice}`))
    expect(await said()).toEqual(['Sauteing', 'Baked'])
    const backdrop = await $.ui.mount(UNDERLAY)
    expect((await backdrop.find({ type: 'Client' })) !== undefined).toBe(choice !== 'off')
    await backdrop.unmount()
  }
  await clock.advance(60_000)
  expect(await said()).toEqual(['Sauteing', 'Baked'])

  // On again, the words on screen change at once.
  await $.command.run(typed(`scene ${SPOKEN}`))
  expect((await $.command.run(typed('WORDS ON'))).text).toBe('Words: on.')
  expect(SCENES[SPOKEN].doing).toContain((await said())[0])

  for (const wrong of ['words maybe', 'words on off', 'words heavy']) {
    expect((await $.command.run(typed(wrong))).text).toBe('Usage: /clint words [on|off]')
  }
  expect(SCENES[SPOKEN].doing).toContain((await said())[0])
  await spinner.unmount()
  await done.unmount()
})

test('a session opens with the words as the last one left them, and on where nothing was kept of them', async ($, on) => {
  engine(on, { scene: SPOKEN, fall: 'heavy', words: 'off' })
  const wordOf = async () => {
    const ui = await $.ui.mount(SPINNER)
    const text = (await ui.find({ type: 'Text' }))?.text
    await ui.unmount()

    return text
  }

  await $.session.start(START)
  expect(await wordOf()).toBe('Sauteing')
  expect((await $.command.run(typed())).text).toMatch(/^Scene: \S+ Fall: heavy\.\nWords: off\./)
})

test('a store from before there was such a setting has the words on', async ($, on) => {
  engine(on, { scene: SPOKEN, fall: 'heavy' })
  await $.session.start(START)

  expect((await $.command.run(typed('words'))).text).toMatch(/^Words: on\./)
  const ui = await $.ui.mount(SPINNER)
  expect(SCENES[SPOKEN].doing).toContain((await ui.find({ type: 'Text' }))?.text)
  await ui.unmount()
})
