import { atom, read, update } from 'claude-code'
import type { Hook, Register } from 'claude-code'

import { dueAt, ruling } from './lib/auto.ts'
import {
  USAGE,
  WORDS_USAGE,
  asked,
  askedWords,
  describe,
  describeWords,
  isWords,
  stripRowsOf,
} from './lib/showing.ts'
import { isDarkBy, isDarkTheme } from './lib/theme.ts'
import { CHOICES, FALLS, NAMES, SCENES, isChoice, isFall, isSceneName, pick } from './scenes.ts'
import type { Choice, Scene, SceneName } from './scenes.ts'

/** Kept in the store, so that the next session opens on the scene this one left. */
const SCENE_KEY = 'scene'
const FALL_KEY = 'fall'
const WORDS_KEY = 'words'
/** The one name to keep free on every host: what it does is the word after it. */
const COMMAND = 'clint'
const BOTH_USAGES = `${USAGE}\n${WORDS_USAGE.replace('Usage:', '      ')}`
const BACKDROP_HINT =
  ' Its backdrop shows in the fullscreen layout only: /tui fullscreen.'
/** A turn that runs long moves on to its scene's next word this often. */
const WORD_MS = 30_000
/** What a shortcut takes after its name. */
const ON_OFF = '[on|off]'

/** A word in the state, since the plugin's contract cannot name the scenes: read through `picked`. */
const scene = atom({ plugin: 'clint', key: 'scene' } as const, 'off')
/** The scene that `auto` stands for now. In the state, so that what shows is drawn again when it changes. */
const due = atom({ plugin: 'clint', key: 'due' } as const, 'off')
const fall = atom({ plugin: 'clint', key: 'fall' } as const, 'normal')
const wordsKept = atom({ plugin: 'clint', key: 'words' } as const, 'on')
const rests = atom({ plugin: 'clint', key: 'rests' } as const, 0)
const beat = atom({ plugin: 'clint', key: 'beat' } as const, 0)
const isDark = atom({ plugin: 'clint', key: 'isDark' } as const, true)

type Dollar = Parameters<Hook<'command.run'>>[0]
type Typed = Parameters<Hook<'command.run'>>[1]

/** What the person picked: nothing, where the state holds a word that is none of the choices. */
async function picked($: Dollar): Promise<Choice> {
  const kept = await read($, scene)

  return isChoice(kept) ? kept : 'off'
}

/** What is showing: the scene that was picked, or for `auto` the one that is due. */
async function showing($: Dollar): Promise<Scene> {
  const choice = await picked($)
  const shown = choice === 'auto' ? await read($, due) : choice

  return isSceneName(shown) ? shown : 'off'
}

/** The scene whose words show: none where the person keeps Claude Code's own. */
async function speaking($: Dollar): Promise<Scene> {
  return (await read($, wordsKept)) === 'off' ? 'off' : showing($)
}

/** Looks at the clock, and notes the scene that is due where it is another. Returns the time. */
async function tellTime($: Dollar): Promise<Date> {
  const at = new Date(await $.clock.now())
  const now = dueAt(at)
  if ((await read($, due)) !== now) {
    await update($, due, () => now)
  }

  return at
}

/** Shows `wanted` and keeps it for the next session. */
async function show($: Dollar, wanted: Choice): Promise<void> {
  await tellTime($)
  await update($, scene, () => wanted)
  if (wanted === 'off') {
    await update($, rests, count => count + 1)
  }
  await $.store.set(SCENE_KEY, wanted)
}

/**
 * What a scene's drawings are keyed by, so that each scene starts its own clock.
 *
 * The engine drops a drawing when one call of it outlasts a second, as where the computer
 * stalls, and may leave it dropped under the same key. Off and on again gives it a new one.
 */
async function keyOf($: Dollar, now: Scene): Promise<string> {
  const count = await read($, rests)

  return count === 0 ? now : `${now} ${count}`
}

/** The name of the person's theme, off its row in `/config`; nothing where it has none. */
async function themeOf($: Dollar): Promise<unknown> {
  return (await $.config.list()).find(row => row.key === 'theme')?.value
}

/** Takes the scenes' colors for a dark or a light theme, by the theme of this name. */
async function suit($: Dollar, theme: unknown): Promise<void> {
  const env = { CLINT_THEME: await $.env.get('CLINT_THEME'), COLORFGBG: await $.env.get('COLORFGBG') }
  await update($, isDark, () => isDarkBy(env, isDarkTheme(theme)))
}

/** What the slash menu says of a scene's shortcut. */
function saidOf(name: SceneName): string {
  return `The ${name} scene: ${SCENES[name].about}`
}

/** A scene's shortcut, `/xmas` for one: the scene of that name on or off, whatever was showing. */
async function toggle($: Dollar, e: Typed, name: SceneName) {
  const word = e.args.trim().toLowerCase()
  if (word !== '' && word !== 'on' && word !== 'off') {
    return { text: `Usage: /${name} [on|off]`, isTextDisplayOnly: true } as const
  }
  const now = await picked($)
  const isOn = word === '' ? now !== name : word === 'on'
  // Turning one scene off leaves another that is showing where it is.
  if (isOn || (await showing($)) === name) {
    await show($, isOn ? name : 'off')
  }
  const hint = isOn && !e.presentation.isFullscreen ? BACKDROP_HINT : ''

  return {
    text: `${describe({ scene: await picked($), fall: await read($, fall) }, await tellTime($))}${hint}`,
    isTextDisplayOnly: true,
  } as const
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    // First, so that a refused command name still leaves the scene as it was kept.
    await tellTime($)
    const kept = await $.store.get(SCENE_KEY)
    if (isChoice(kept)) {
      await update($, scene, () => kept)
    }
    const keptFall = await $.store.get(FALL_KEY)
    if (isFall(keptFall)) {
      await update($, fall, () => keptFall)
    }
    const keptWords = await $.store.get(WORDS_KEY)
    if (isWords(keptWords)) {
      await update($, wordsKept, () => keptWords)
    }
    // A Claude Code that does not tell its theme leaves it to the environment, and that failing to dark.
    await suit($, await themeOf($).catch(() => undefined)).catch(() => undefined)
    await $.command.register({
      name: COMMAND,
      description: `Scenes for the terminal: ${NAMES.join(', ')}`,
      argumentHint: `scene [${CHOICES.join('|')}] [${FALLS.join('|')}], or words ${ON_OFF}`,
    })
    // A shortcut whose name is taken is left out: `/clint scene` still reaches its scene.
    const refused = (error: unknown) => $.ui.log(`clint: a shortcut is left out: ${String(error)}`)
    // Each shortcut is spelled out, here and where it is answered below, so that Claude Code
    // can read off this file which commands the plugin takes. A new scene adds a line to each.
    await $.command.register({ name: 'xmas', description: saidOf('xmas'), argumentHint: ON_OFF }).catch(refused)
    await $.command.register({ name: 'winter', description: saidOf('winter'), argumentHint: ON_OFF }).catch(refused)
    await $.command.register({ name: 'chatsubo', description: saidOf('chatsubo'), argumentHint: ON_OFF }).catch(refused)
    await $.command.register({ name: 'inferno', description: saidOf('inferno'), argumentHint: ON_OFF }).catch(refused)
    await $.command.register({ name: 'swamp', description: saidOf('swamp'), argumentHint: ON_OFF }).catch(refused)
    // Started here, as work that outlives this dispatch. With no scene's words showing they stay where they are.
    $.clock.every(WORD_MS, () => {
      // The same clock sees that `auto` changes when its hour comes.
      void tellTime($)
        .then(() => speaking($))
        .then(now => (now === 'off' ? undefined : update($, beat, count => count + 1)))
    })

    return next(e)
  })

  // The person picked another theme, in `/theme` or `/config`: the scene follows it, once it is set.
  on('config.set', { key: 'theme' }, async ($, e, next) => {
    const set = await next(e)
    if (set.deny === undefined) {
      await suit($, set.value)
    }

    return set
  })

  on('command.run', { command: 'clint' }, async ($, e) => {
    const words = e.args.toLowerCase()
    const whose = askedWords(words)
    if (whose === 'usage') {
      return { text: WORDS_USAGE, isTextDisplayOnly: true }
    }
    if (whose === 'ask') {
      return { text: `${describeWords(await read($, wordsKept))}\n${WORDS_USAGE}`, isTextDisplayOnly: true }
    }
    if (whose !== undefined) {
      await update($, wordsKept, () => whose)
      await $.store.set(WORDS_KEY, whose)

      return { text: describeWords(whose), isTextDisplayOnly: true }
    }
    const now = { scene: await picked($), fall: await read($, fall) }
    const at = await tellTime($)
    // The same words as on every other host: `scene` may be left out.
    const wanted = asked(words, now)
    if (wanted === 'usage') {
      return { text: BOTH_USAGES, isTextDisplayOnly: true }
    }
    if (wanted === 'ask') {
      const lines = [
        ...NAMES.map(name => `  ${name}: ${SCENES[name].about}`),
        '  auto: one of these, by the date and the hour',
      ]

      const rule = now.scene === 'auto' ? [ruling()] : []
      const own = (await read($, wordsKept)) === 'off' ? [describeWords('off')] : []

      return { text: [describe(now, at), ...rule, ...own, ...lines, BOTH_USAGES].join('\n'), isTextDisplayOnly: true }
    }
    const isFallSaid = words.split(/\s+/).some(isFall)
    if (isFallSaid) {
      await update($, fall, () => wanted.fall)
      await $.store.set(FALL_KEY, wanted.fall)
    }
    if (words.split(/\s+/).some(isChoice)) {
      await show($, wanted.scene)
    }
    // With no scene showing, the fall just set would otherwise go unsaid.
    const kept = wanted.scene === 'off' && isFallSaid ? ` Fall: ${wanted.fall}.` : ''
    const hint = wanted.scene !== 'off' && !e.presentation.isFullscreen ? BACKDROP_HINT : ''

    return { text: `${describe(wanted, at)}${kept}${hint}`, isTextDisplayOnly: true }
  })

  on('command.run', { command: 'xmas' }, ($, e) => toggle($, e, 'xmas'))
  on('command.run', { command: 'winter' }, ($, e) => toggle($, e, 'winter'))
  on('command.run', { command: 'chatsubo' }, ($, e) => toggle($, e, 'chatsubo'))
  on('command.run', { command: 'inferno' }, ($, e) => toggle($, e, 'inferno'))
  on('command.run', { command: 'swamp' }, ($, e) => toggle($, e, 'swamp'))

  on('ui.render', { component: 'Underlay' }, async ($, e, next) => {
    const now = await showing($)
    if (now === 'off' || e.surface !== 'terminal') {
      return next(e)
    }
    const amount = SCENES[now].amounts[await read($, fall)]
    const { Box, Client } = $.ui.resolve(e)

    return (
      <Box>
        <Client
          key={await keyOf($, now)}
          module="./backdrop-client.ts"
          props={{ scene: now, amount, isDark: await read($, isDark), isWorking: e.props.isWorking }}
          width="100%"
          height="100%"
        />
      </Box>
    )
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (e.surface !== 'terminal' || e.props.hasSurvey) {
      return next(e)
    }
    const now = await showing($)
    const rows = stripRowsOf(now)
    if (rows === 0 || e.props.maxRows < rows) {
      return next(e)
    }
    const { Box, Client } = $.ui.resolve(e)

    return (
      <Box>
        <Client
          key={await keyOf($, now)}
          module="./strip-client.ts"
          props={{ scene: now }}
          width={e.props.bodyColumns}
          height={rows}
        />
      </Box>
    )
  })

  on('ui.render', { component: 'Spinner' }, async ($, e, next) => {
    const now = await speaking($)
    const words = now === 'off' ? [] : SCENES[now].doing
    if (e.surface !== 'terminal' || words.length === 0) {
      return next(e)
    }
    const word = pick(words, e.props.word, await read($, beat))

    return next({ ...e, props: { ...e.props, word } })
  })

  on('ui.render', { component: 'TurnDuration' }, async ($, e, next) => {
    const now = await speaking($)
    const words = now === 'off' ? [] : SCENES[now].done
    if (words.length === 0) {
      return next(e)
    }

    return next({ ...e, props: { ...e.props, word: pick(words, e.props.word) } })
  })
}
