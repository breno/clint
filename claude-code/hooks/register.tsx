import { atom, read, update } from 'claude-code'
import type { Hook, Register } from 'claude-code'

import type { Fall, Scene, SceneName } from '../types'
import { FALLS, NAMES, SCENES, isFall, isScene, pick } from './scenes'

/** Kept in the store, so that the next session opens on the scene this one left. */
const SCENE_KEY = 'scene'
const FALL_KEY = 'fall'
/** The one name to keep free on every host: what it does is the word after it. */
const COMMAND = 'clint'
const USAGE = `Usage: /${COMMAND} scene [${[...NAMES, 'off'].join('|')}] [${FALLS.join('|')}]`
const BACKDROP_HINT =
  ' Its backdrop shows in the fullscreen layout only: /tui fullscreen.'
/** A turn that runs long moves on to its scene's next word this often. */
const WORD_MS = 30_000

const scene = atom({ plugin: 'clint', key: 'scene' } as const, 'off')
const fall = atom({ plugin: 'clint', key: 'fall' } as const, 'normal')
const beat = atom({ plugin: 'clint', key: 'beat' } as const, 0)

type Dollar = Parameters<Hook<'command.run'>>[0]
type Typed = Parameters<Hook<'command.run'>>[1]

function say(now: Scene, thick: Fall): string {
  return now === 'off' ? 'Scene: off.' : `Scene: ${now}, ${thick}.`
}

/** Shows `wanted` and keeps it for the next session. */
async function show($: Dollar, wanted: Scene): Promise<void> {
  await update($, scene, () => wanted)
  await $.store.set(SCENE_KEY, wanted)
}

/** `/xmas`, `/winter`, `/chatsubo`: the scene of that name on or off, whatever was showing. */
async function toggle($: Dollar, e: Typed, name: SceneName) {
  const word = e.args.trim().toLowerCase()
  if (word !== '' && word !== 'on' && word !== 'off') {
    return { text: `Usage: /${name} [on|off]`, isTextDisplayOnly: true } as const
  }
  const now = await read($, scene)
  const isOn = word === '' ? now !== name : word === 'on'
  // Turning one scene off leaves another that is showing where it is.
  if (isOn || now === name) {
    await show($, isOn ? name : 'off')
  }
  const hint = isOn && !e.presentation.isFullscreen ? BACKDROP_HINT : ''

  return {
    text: `${say(await read($, scene), await read($, fall))}${hint}`,
    isTextDisplayOnly: true,
  } as const
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    // First, so that a refused command name still leaves the scene as it was kept.
    const kept = await $.store.get(SCENE_KEY)
    if (isScene(kept)) {
      await update($, scene, () => kept)
    }
    const keptFall = await $.store.get(FALL_KEY)
    if (isFall(keptFall)) {
      await update($, fall, () => keptFall)
    }
    await $.command.register({
      name: COMMAND,
      description: `Scenes for the terminal: ${NAMES.join(', ')}`,
      argumentHint: `scene [${NAMES.join('|')}|off] [${FALLS.join('|')}]`,
    })
    // A shortcut whose name is taken is left out: `/clint scene` still reaches its scene.
    const refused = (error: unknown) => $.ui.log(`clint: a shortcut is left out: ${String(error)}`)
    await $.command
      .register({
        name: 'xmas',
        description: `The xmas scene: ${SCENES.xmas.about}`,
        argumentHint: '[on|off]',
      })
      .catch(refused)
    await $.command
      .register({
        name: 'winter',
        description: `The winter scene: ${SCENES.winter.about}`,
        argumentHint: '[on|off]',
      })
      .catch(refused)
    await $.command
      .register({
        name: 'chatsubo',
        description: `The chatsubo scene: ${SCENES.chatsubo.about}`,
        argumentHint: '[on|off]',
      })
      .catch(refused)
    // Started here, as work that outlives this dispatch. With no scene showing it writes nothing.
    $.clock.every(WORD_MS, () => {
      void read($, scene).then(now =>
        now === 'off' ? undefined : update($, beat, count => count + 1),
      )
    })

    return next(e)
  })

  on('command.run', { command: 'clint' }, async ($, e) => {
    const [verb, ...words] = e.args.trim().toLowerCase().split(/\s+/).filter(Boolean)
    if (verb !== undefined && verb !== 'scene') {
      return { text: USAGE, isTextDisplayOnly: true }
    }
    let wanted: Scene | undefined
    let thick: Fall | undefined
    for (const word of words) {
      if (wanted === undefined && isScene(word)) {
        wanted = word
      } else if (thick === undefined && isFall(word)) {
        thick = word
      } else {
        return { text: USAGE, isTextDisplayOnly: true }
      }
    }
    if (wanted === undefined && thick === undefined) {
      const lines = NAMES.map(name => `  ${name}: ${SCENES[name].about}`)
      const now = say(await read($, scene), await read($, fall))

      return { text: [now, ...lines, USAGE].join('\n'), isTextDisplayOnly: true }
    }
    if (thick !== undefined) {
      const chosen = thick
      await update($, fall, () => chosen)
      await $.store.set(FALL_KEY, chosen)
    }
    if (wanted !== undefined) {
      await show($, wanted)
    }
    const now = await read($, scene)
    // With no scene showing, the fall just set would otherwise go unsaid.
    const kept = now === 'off' && thick !== undefined ? ` Fall: ${thick}.` : ''
    const hint = now !== 'off' && !e.presentation.isFullscreen ? BACKDROP_HINT : ''

    return {
      text: `${say(now, await read($, fall))}${kept}${hint}`,
      isTextDisplayOnly: true,
    }
  })

  on('command.run', { command: 'xmas' }, ($, e) => toggle($, e, 'xmas'))
  on('command.run', { command: 'winter' }, ($, e) => toggle($, e, 'winter'))
  on('command.run', { command: 'chatsubo' }, ($, e) => toggle($, e, 'chatsubo'))

  on('ui.render', { component: 'Underlay' }, async ($, e, next) => {
    const now = await read($, scene)
    if (now === 'off' || e.surface !== 'terminal') {
      return next(e)
    }
    const amount = SCENES[now].amounts[await read($, fall)]
    const { Box, Client } = $.ui.resolve(e)

    return (
      <Box>
        {now === 'chatsubo' ? (
          <Client
            key="rain"
            module="./chatsubo/rain-client.ts"
            props={{ amount }}
            width="100%"
            height="100%"
          />
        ) : (
          <Client
            key="weather"
            module="./winter/weather-client.ts"
            props={{ amount, isChanging: now === 'winter' }}
            width="100%"
            height="100%"
          />
        )}
      </Box>
    )
  })

  on('ui.render', { component: 'AbovePrompt' }, async ($, e, next) => {
    if (e.surface !== 'terminal' || e.props.hasSurvey) {
      return next(e)
    }
    const now = await read($, scene)
    const rows = now === 'off' ? 0 : SCENES[now].bandRows
    if (rows === 0 || e.props.maxRows < rows) {
      return next(e)
    }
    const { Box, Client } = $.ui.resolve(e)

    return (
      <Box>
        {now === 'chatsubo' ? (
          <Client
            key="neon"
            module="./chatsubo/neon-client.ts"
            props={null}
            width={e.props.bodyColumns}
            height={rows}
          />
        ) : (
          <Client
            key="lights"
            module="./xmas/lights-client.ts"
            props={null}
            width={e.props.bodyColumns}
            height={rows}
          />
        )}
      </Box>
    )
  })

  on('ui.render', { component: 'Spinner' }, async ($, e, next) => {
    const now = await read($, scene)
    const words = now === 'off' ? [] : SCENES[now].doing
    if (e.surface !== 'terminal' || words.length === 0) {
      return next(e)
    }
    const word = pick(words, e.props.word, await read($, beat))

    return next({ ...e, props: { ...e.props, word } })
  })

  on('ui.render', { component: 'TurnDuration' }, async ($, e, next) => {
    const now = await read($, scene)
    const words = now === 'off' ? [] : SCENES[now].done
    if (words.length === 0) {
      return next(e)
    }

    return next({ ...e, props: { ...e.props, word: pick(words, e.props.word) } })
  })
}
