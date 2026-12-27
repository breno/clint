/** @jsxImportSource @opentui/solid */
import { readFileSync } from 'node:fs'
import { homedir } from 'node:os'

import { RGBA, TextAttributes } from '@opentui/core'
import type { CliRenderer, OptimizedBuffer, Renderable } from '@opentui/core'
import type { TuiPlugin, TuiPluginModule } from '@opencode-ai/plugin/tui'
import type { Plugin } from '@opencode/plugin/tui'

import { paintFall, paintStrip } from './paint'
import {
  FRAME_MS,
  HINT,
  NOTHING,
  USAGE,
  asked,
  backdropOf,
  choices,
  chosen,
  describe,
  eased,
  firstOf,
  keptPath,
  resolved,
  showingOf,
  starting,
  stripOf,
  stripRowsOf,
} from './scene'
import type { Kept, Showing } from './scene'
import { isWorkingIn1, isWorkingIn2 } from './turn'

/**
 * clint for OpenCode. One file answers both lines of it: `tui` is what
 * OpenCode 1 calls, `setup` what OpenCode 2 does. Each hands the same stage
 * its renderer and says where the scene is kept.
 */

/** What the stage needs of a host. */
type Host = {
  renderer: CliRenderer
  showing: () => Showing
  isDark: () => boolean
  /** Whether the session on screen has a turn running. */
  isWorking: () => boolean
}

/** Under which name the scene is kept between sessions. */
const KEPT = 'clint'
/** Under which name OpenCode 1 keeps that the hint was said. */
const HINTED = 'clint_hinted'
/** How often OpenCode 1's store is asked whether it can be read yet. */
const READY_MS = 100
/** How often the stage looks for a scene changed elsewhere: another window, or a store read late. */
const WATCH_MS = 1000
/** A background that lets a cell's own show through. */
const CLEAR = RGBA.fromValues(0, 0, 0, 0)

/**
 * Draws whatever the host says is showing. The backdrop is painted into the
 * blank cells of each finished frame; the strip is a few rows a slot holds
 * open, painted as the frame reaches them.
 */
function stage(host: Host) {
  const colors = new Map<string, RGBA>()
  const strips = new Set<Renderable>()
  let ms = 0
  /** How far a running turn has the fall: see `lib/work.ts`. */
  let lift = 0
  let isFocused = true
  let frames: ReturnType<typeof setInterval> | undefined
  let seen = ''

  const colored = (inks: readonly string[]): RGBA[] =>
    inks.map(ink => {
      const known = colors.get(ink)
      if (known) {
        return known
      }
      const fresh = RGBA.fromHex(ink)
      colors.set(ink, fresh)

      return fresh
    })

  /** An OpenCode that cannot say is one with no turn running. */
  const isWorking = () => {
    try {
      return host.isWorking()
    } catch {
      return false
    }
  }

  const backdrop = (frame: OptimizedBuffer) => {
    const { scene, fall } = host.showing()
    if (scene === 'off') {
      return
    }
    const { cells, inks } = backdropOf(
      { scene, fall },
      frame.width,
      frame.height,
      ms,
      host.isDark(),
      lift,
    )
    paintFall(frame, cells, colored(inks), CLEAR)
  }

  function strip(this: Renderable, frame: OptimizedBuffer) {
    const { scene } = host.showing()
    if (scene === 'off') {
      return
    }
    const { cells, inks } = stripOf(scene, this.width, ms)
    paintStrip(frame, cells, colored(inks), CLEAR, {
      left: this.x,
      top: this.y,
      width: this.width,
      bold: TextAttributes.BOLD,
    })
  }

  /** Sizes each strip and starts or stops the frames, to suit what is showing now. */
  const sync = () => {
    const { scene, fall } = host.showing()
    const rows = stripRowsOf(scene)
    for (const held of strips) {
      if (held.isDestroyed) {
        strips.delete(held)
        continue
      }
      held.height = rows
      held.visible = rows > 0
    }
    // The scene rests while the window is in the background.
    const isMoving = scene !== 'off' && isFocused
    if (isMoving && !frames) {
      frames = setInterval(() => {
        ms += FRAME_MS
        lift = eased(lift, isWorking(), FRAME_MS)
        host.renderer.requestRender()
      }, FRAME_MS)
    } else if (!isMoving && frames) {
      clearInterval(frames)
      frames = undefined
    }
    if (seen !== `${scene} ${fall}`) {
      seen = `${scene} ${fall}`
      host.renderer.requestRender()
    }
  }

  const onFocus = () => {
    isFocused = true
    sync()
  }
  const onBlur = () => {
    isFocused = false
    sync()
  }
  host.renderer.addPostProcessFn(backdrop)
  host.renderer.on('focus', onFocus)
  host.renderer.on('blur', onBlur)
  const watch = setInterval(sync, WATCH_MS)
  sync()

  return {
    sync,
    /** The rows a slot holds open for the scene's strip. */
    Strip: () => {
      const rows = stripRowsOf(host.showing().scene)

      return (
        <box
          flexShrink={0}
          height={rows}
          visible={rows > 0}
          ref={(held: Renderable) => strips.add(held)}
          renderAfter={strip}
        />
      )
    },
    stop() {
      clearInterval(watch)
      clearInterval(frames)
      host.renderer.removePostProcessFn(backdrop)
      host.renderer.off('focus', onFocus)
      host.renderer.off('blur', onBlur)
      host.renderer.requestRender()
    },
  }
}

/**
 * The scene the `clint` command keeps, in `~/.config/clint/state.json`: what `clint pick` and
 * `clint scene` set for every program. Nothing where there is no such file, or no scene in it.
 */
function keptByCommand(): Kept | undefined {
  try {
    const path = keptPath({ XDG_CONFIG_HOME: process.env.XDG_CONFIG_HOME, HOME: homedir() })

    return path === undefined ? undefined : firstOf(readFileSync(path, 'utf8'))
  } catch {
    return undefined
  }
}

/** OpenCode 1: the scene is kept in the app's own store, and `/clint` opens a picker. */
const tui: TuiPlugin = async api => {
  const picked = () => showingOf(api.kv.get<unknown>(KEPT))
  /** What the list is on while it is open: it shows, and is not kept. */
  let tried: Kept | undefined
  const scenes = stage({
    renderer: api.renderer,
    showing: () => resolved(tried ?? picked(), new Date()),
    isDark: () => api.theme.mode() === 'dark',
    isWorking: () => isWorkingIn1(api),
  })
  api.lifecycle.onDispose(scenes.stop)

  const show = (next: Kept) => {
    api.kv.set(KEPT, next)
    scenes.sync()
    api.ui.toast({ message: describe(next) })
  }
  /** Shows what the list is on, or with nothing, what is kept again. */
  const tryOut = (next?: Kept) => {
    tried = next
    scenes.sync()
  }
  const choose = () => {
    const DialogSelect = api.ui.DialogSelect
    api.ui.dialog.replace(
      () => (
        <DialogSelect
          title="clint"
          options={choices()}
          current={picked().scene}
          // Each choice shows as the list reaches it. Only Enter keeps one.
          onMove={choice => tryOut(chosen(choice.value, picked()))}
          onSelect={choice => {
            const next = chosen(choice.value, picked())
            tryOut()
            api.ui.dialog.clear()
            if (next) {
              show(next)
            }
          }}
        />
      ),
      // Closed with no pick: what was showing is back.
      () => tryOut(),
    )
  }

  // Once the store can be read. An OpenCode that does not say whether it can is taken to be ready.
  const waiting = setInterval(() => {
    if (api.kv.ready === false) {
      return
    }
    clearInterval(waiting)
    try {
      // Nothing kept under the name, however the store says so, is no scene ever picked here.
      const own = { isPicked: (api.kv.get<unknown>(KEPT) ?? undefined) !== undefined, isHinted: api.kv.get<unknown>(HINTED) === true }
      const start = starting(own, keptByCommand)
      if (start === 'hint') {
        api.kv.set(HINTED, true)
        api.ui.toast({ message: HINT })
      } else if (start) {
        api.kv.set(KEPT, start)
        scenes.sync()
      }
    } catch {
      // A first scene and a hint are extras: OpenCode is not theirs to break.
    }
  }, READY_MS)
  api.lifecycle.onDispose(() => clearInterval(waiting))

  api.keymap.registerLayer({
    commands: [
      {
        name: 'clint.scene',
        title: 'clint: choose a scene',
        category: 'clint',
        namespace: 'palette',
        slashName: 'clint',
        run: choose,
      },
    ],
  })
  api.slots.register({
    slots: {
      app_bottom: () => <scenes.Strip />,
    },
  })
}

/**
 * What OpenCode 2 keeps. Its store starts as no scene, so that one was picked here needs a mark of
 * its own, and so does the hint. A store from before the marks holds a scene, or reads as never picked.
 */
type Own = Kept & { isPicked?: boolean; isHinted?: boolean }

/** OpenCode 2: the scene is kept in the plugin's store, and `/clint` takes words or opens a picker. */
const setup: Plugin.Definition['setup'] = context => {
  const [kept, keep] = context.storage.store<Own>(KEPT, {
    initial: { ...NOTHING },
  })
  const picked = () => showingOf(kept)
  const scenes = stage({
    renderer: context.renderer,
    showing: () => resolved(picked(), new Date()),
    isDark: () => context.themeMode === 'dark',
    isWorking: () => isWorkingIn2(context),
  })

  const show = (next: Kept) => {
    void keep(draft => {
      draft.scene = next.scene
      draft.fall = next.fall
      draft.isPicked = true
    }).then(scenes.sync)
    context.ui.toast.show({ message: describe(next) })
  }
  // This list has no way to say which choice it is on, so a scene shows once it is picked.
  const choose = async () => {
    const choice = await context.ui.dialog.select<string>({
      title: 'clint',
      options: choices(),
      current: picked().scene,
    })
    const next = chosen(choice, picked())
    if (next) {
      show(next)
    }
  }
  const isOwn = (own: Own) => own.isPicked === true || own.scene !== 'off'
  if (!isOwn(kept)) {
    let start: ReturnType<typeof starting>
    void keep(draft => {
      // Judged on what the store holds by now, which may be more than what it started as.
      start = starting({ isPicked: isOwn(draft), isHinted: draft.isHinted === true }, keptByCommand)
      if (start === 'hint') {
        draft.isHinted = true
      } else if (start) {
        draft.scene = start.scene
        draft.fall = start.fall
        draft.isPicked = true
      }
    })
      .then(() => {
        scenes.sync()
        if (start === 'hint') {
          context.ui.toast.show({ message: HINT })
        }
      })
      // A first scene and a hint are extras: OpenCode is not theirs to break.
      .catch(() => undefined)
  }

  context.keymap.layer(() => ({
    mode: 'global',
    commands: [
      {
        id: 'clint.scene',
        title: 'clint: choose a scene',
        group: 'clint',
        palette: true as const,
        slash: { name: 'clint', arguments: true as const },
        run: (input?: string) => {
          const next = asked(input, picked())
          if (next === 'ask') {
            void choose()
          } else if (next === 'usage') {
            context.ui.toast.show({ message: USAGE, variant: 'warning' })
          } else {
            show(next)
          }
        },
      },
    ],
  }))
  // Above the prompt in a session; on the home screen, above its footer.
  const unclaims = [
    context.ui.slot({
      append: 'session.composer.top',
      render: () => <scenes.Strip />,
    }),
    context.ui.slot({
      before: 'home.footer',
      render: () => <scenes.Strip />,
    }),
  ]

  return () => {
    for (const unclaim of unclaims) {
      unclaim()
    }
    scenes.stop()
  }
}

const plugin: TuiPluginModule & Plugin.Definition = { id: 'clint', tui, setup }

export default plugin
