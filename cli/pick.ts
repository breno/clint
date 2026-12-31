import { existsSync } from 'node:fs'

import { NOTHING, describe, resolved } from '../adapters/claude-code/hooks/lib/showing.ts'
import type { Kept } from '../adapters/claude-code/hooks/lib/showing.ts'
import { FALLS, NAMES, isSceneName } from '../adapters/claude-code/hooks/scenes.ts'
import { hasTerminal, show } from './play.ts'
import type { Lines, Playing, Span } from './play.ts'
import { probe } from './probe.ts'
import type { Probed } from './probe.ts'
import { readState, statePath } from './state.ts'

/**
 * `clint pick`: the scenes one at a time, each as `clint play` shows it. The
 * arrows go through them, Enter keeps the one that is showing, and any other
 * key leaves what is kept as it was.
 *
 * It also opens by itself, once, where no scene was ever picked or declined:
 * at the installer's end, and at the first `clint wrap`. See `offer`.
 */

const USAGE = 'Usage: clint pick'
const [FIRST = 'xmas'] = NAMES
/** An arrow key, in either of the two ways a terminal sends one. */
const ARROW = /^\x1b[[O]([ABCD])/
/** What Enter sends. */
const ENTER = /^[\r\n]/
/** How far the pick reaches in the two programs that keep a scene themselves: they start with it, and then keep their own. */
const ELSEWHERE = 'Claude Code and OpenCode take it once, where they have kept none yet. After that, /clint picks there.'

/** How long the terminal has to say what its background is. */
const PROBE_MS = 1000
/**
 * How long a picker that opened by itself waits for a first key. A terminal can be there with
 * nobody at it: an agent or a script that runs commands on one. With no key, it leaves.
 */
export const LIMIT_MS = 30_000
/** How soon after the picker shows a key was surely meant for something else: nobody reads it and answers in less. */
export const GLANCE_MS = 300
/** Set to anything, this keeps the picker from opening by itself. `clint pick` opens all the same. */
export const NO_PICKER = 'CLINT_NO_PICKER'
/**
 * The smallest window the picker opens in by itself. In a narrower one its lines are cut short. In
 * a shorter one they leave the scene no room: two lines at the head, a word, a strip of two rows,
 * the prompt and the line at the foot take seven rows, and the backdrop needs a few to itself.
 */
export const LEAST = { columns: 48, rows: 12 } as const

/** The smallest window with room for its box and for the scene around it. In a smaller one, lines at the edges say the same. */
export const BOXED = { columns: 64, rows: 20 } as const

/** How the picker ended: Enter keeps what shows, any other key leaves. Neither, where a signal ended it. */
type End = 'keep' | 'leave'

/** What the keys typed leave showing, and how they end it, if they do. The arrows move, and no other key does. */
export function keyed(keys: string, { scene, fall }: Playing): { now: Playing; end?: End } {
  for (let rest = keys; rest !== ''; rest = rest.slice(3)) {
    const arrow = ARROW.exec(rest)?.[1]
    if (arrow === undefined) {
      return { now: { scene, fall }, end: ENTER.test(rest) ? 'keep' : 'leave' }
    }
    if (arrow === 'A' || arrow === 'B') {
      // Up is heavier, down lighter, and neither goes round.
      fall = FALLS[FALLS.indexOf(fall) + (arrow === 'A' ? 1 : -1)] ?? fall
    } else {
      // Right is the next scene, left the one before, round the ends.
      scene = NAMES[(NAMES.indexOf(scene) + (arrow === 'C' ? 1 : NAMES.length - 1)) % NAMES.length] ?? scene
    }
  }

  return { now: { scene, fall } }
}

/** That it leaves by itself, for as long as it would. */
function limitOf(limitMs?: number): string {
  return limitMs === undefined ? '' : `With no key in ${Math.round(limitMs / 1000)} seconds, it skips by itself.`
}

/** The box: what is showing, and what the keys do. It keeps its size, whatever shows and whether or not the limit still stands. */
function boxOf({ scene, fall }: Playing, offer?: { limitMs?: number }): Span[][] {
  const wide = Math.max(...[...NAMES, ...FALLS].map(({ length }) => length))
  const limit = limitOf(offer?.limitMs)

  return [
    [{ text: offer ? 'clint: pick a scene' : 'Pick a scene', isBold: true }],
    [],
    [{ text: '\u2190 \u2192  scene   ' }, { text: scene.padEnd(wide), isBold: true }, { text: `  ${NAMES.indexOf(scene) + 1} of ${NAMES.length}` }],
    [{ text: '\u2191 \u2193  fall    ' }, { text: fall, isBold: true }],
    [],
    [{ text: 'Enter', isBold: true }, { text: ` keeps it    any other key ${offer ? 'skips' : 'quits'}` }],
    ...(offer ? [[{ text: limit.padEnd(limitOf(LIMIT_MS).length) }]] : []),
  ]
}

/**
 * What stands while the picker is open: the box, where the window has room for it. Where not, what is
 * showing and what the keys do at the foot, and at the head, in a picker that opened by itself, why
 * it is there, and until a first key that it leaves by itself. In a window too narrow for all of a
 * line, less of it.
 */
export function linesOf(
  { scene, fall }: Playing,
  { columns, rows }: { columns: number; rows: number },
  offer?: { limitMs?: number },
): Lines {
  if (columns >= BOXED.columns && rows >= BOXED.rows) {
    return { box: boxOf({ scene, fall }, offer) }
  }
  const name = { text: `${scene} ${NAMES.indexOf(scene) + 1}/${NAMES.length}`, isBold: true }
  const thick = { text: fall, isBold: true }
  const full = [
    { text: '\u2190 \u2192 scene: ' },
    name,
    { text: '   \u2191 \u2193 fall: ' },
    thick,
    { text: `   Enter keeps it   other keys ${offer ? 'skip' : 'quit'}` },
  ]
  const short = [{ text: '\u2190 \u2192 ' }, name, { text: '   \u2191 \u2193 ' }, thick, { text: '   Enter keeps it' }]
  const fits = (text: string) => text.length < columns
  const foot = fits(full.map(({ text }) => text).join('')) ? full : short
  if (!offer) {
    return { foot }
  }
  const why = 'clint: no scene is picked yet.'
  const how = `${why} Pick one, or press any other key to skip.`
  const { limitMs } = offer
  const limit = limitMs === undefined ? [] : [limitOf(limitMs)]

  return { head: [fits(how) ? how : why, ...limit], foot }
}

/**
 * Opens the picker on what is kept, or on the first scene. Resolves to the exit code, what showed
 * last, and how it ended. Where it opens by itself, `offered` is what the terminal said of itself
 * and how long it waits for a first key. Keys that come within `unseenMs` were typed before it could be seen: they
 * end it, and are handed back as `ahead`.
 */
async function picker(
  offered?: { probed: Probed; limitMs: number; unseenMs: number },
): Promise<{ code: number; now: Playing; end?: End; ahead?: Buffer }> {
  const kept = readState()
  const due = resolved(kept, new Date()).scene
  let last: { now: Playing; end?: End } = { now: { scene: isSceneName(due) ? due : FIRST, fall: kept.fall } }
  let isTimed = true
  let ahead: Buffer | undefined
  const code = await show({
    first: last.now,
    typed: keys => {
      isTimed = false
      last = keyed(keys, last.now)

      return last.end === undefined ? last.now : undefined
    },
    linesOf: (now, window) => linesOf(now, window, offered && (isTimed ? { limitMs: offered.limitMs } : {})),
    ...offered,
    early: keys => {
      ahead = ahead ? Buffer.concat([ahead, keys]) : keys
    },
  })

  return { code, ...last, ...(ahead ? { ahead } : {}) }
}

/**
 * The picker, opened by itself: only where no scene was ever picked or declined, which is where
 * nothing is kept, with a terminal on both ends that is large enough, and not where `CI` or
 * `CLINT_NO_PICKER` is set to anything. It resolves to how it ended. With no key in `LIMIT_MS`,
 * that is as any key but Enter ends it.
 *
 * Keys typed before it could be seen were meant for what comes next. It then does not open, or
 * closes at once, and hands them back as `ahead`. `isOpened` says whether anybody could have seen
 * it. Where nobody could, nothing is to be kept, so that a person at a later terminal is still asked.
 *
 * None of this shows that a person is there, only that a terminal is and nothing says otherwise.
 */
export async function offer(
  limitMs = LIMIT_MS,
): Promise<{ code: number; isOpened: boolean; ahead: Buffer; now?: Playing; end?: End }> {
  const { env, stdin, stdout } = process
  const unopened = { code: 0, isOpened: false, ahead: Buffer.alloc(0) }
  const isAsked = !existsSync(statePath()) && !env.CI && !env[NO_PICKER]
  const hasRoom = stdout.columns >= LEAST.columns && stdout.rows >= LEAST.rows
  if (!isAsked || !stdin.isTTY || !stdout.isTTY || !hasRoom) {
    return unopened
  }
  // As where it draws: made now, since making this stream blocks once the terminal is gone.
  void process.stderr
  stdin.setRawMode(true)
  const askedAt = performance.now()
  const probed = await probe(stdin, stdout, PROBE_MS)
  // There and back once more is how long a key may still be on its way that was typed before the picker came.
  const unseenMs = performance.now() - askedAt + GLANCE_MS
  if (probed.typed.length > 0) {
    stdin.setRawMode(false)

    return { ...unopened, ahead: probed.typed }
  }
  const { code, now, end, ahead } = await picker({ probed, limitMs, unseenMs })
  if (ahead && code === 0) {
    return { ...unopened, ahead }
  }

  // The limit ends it with no key, and that is as a key that skips.
  return { code, isOpened: true, ahead: unopened.ahead, now, ...(code === 0 ? { end: end ?? 'leave' } : {}) }
}

/**
 * `clint pick`, and `clint pick once`, which the installer runs at its end: the picker as `offer`
 * opens it, where Enter keeps the scene and anything else keeps nothing. `keep` keeps a scene and
 * says the line it is given. Returns the exit code.
 */
export async function pick(words: string[], keep: (next: Kept, said: string) => number): Promise<number> {
  const isOnce = words[0] === 'once'
  if (words.length > (isOnce ? 1 : 0)) {
    process.stderr.write(`${USAGE}\n`)

    return 2
  }
  if (isOnce) {
    const { code, now, end } = await offer()

    return now && end === 'keep' ? keep({ ...NOTHING, ...now }, describe(now)) : code
  }
  if (!hasTerminal('pick')) {
    return 1
  }
  const { code, now, end } = await picker()
  if (end === 'keep') {
    // What else is kept stays: the words, and the minutes of `clint idle`.
    return keep({ ...readState(), ...now }, `${describe(now)} ${ELSEWHERE}`)
  }
  if (end === 'leave') {
    process.stdout.write('Nothing changed.\n')
  }

  return code
}
