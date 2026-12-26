/**
 * What processes used, from what `ps` says of them. It only reads and adds up;
 * `cost.ts` runs `ps`.
 */

/** What `ps` is asked for, of every process: these columns, with no heading. */
export const COLUMNS = ['-axo', 'pid=,ppid=,cputime=,rss=']

/** One process: its parent, the processor time it has used so far, and the memory it holds. */
export type Used = { parent: number; seconds: number; megabytes: number }

/** Every process by its number. */
export type Look = Map<number, Used>

export function lookOf(said: string): Look {
  const look: Look = new Map()
  for (const line of said.trim().split('\n')) {
    const [pid, parent, time = '', kilobytes] = line.trim().split(/\s+/)
    look.set(Number(pid), { parent: Number(parent), seconds: secondsOf(time), megabytes: Number(kilobytes) / 1024 })
  }

  return look
}

/** `12:34.56` on macOS, with minutes past 60. `01:02:03` on Linux, or `4-01:02:03` once it has used days. */
function secondsOf(time: string): number {
  const [clock = '', days = '0'] = time.split('-').reverse()

  return Number(days) * 86_400 + clock.split(':').reduce((sum, part) => sum * 60 + Number(part), 0)
}

/** A process and all that it started, and they started, as long as each one's parent is still there. */
export function familyOf(look: Look, pid: number): number[] {
  const family = look.has(pid) ? [pid] : []
  // The list grows as it is walked.
  for (const parent of family) {
    for (const [child, used] of look) {
      if (used.parent === parent) {
        family.push(child)
      }
    }
  }

  return family
}

/**
 * The processor time some processes used between two looks, and the memory they hold at the second.
 * One that began in between counts from nothing. One that ended in between is not seen.
 */
export function usedBetween(before: Look, after: Look, pids: number[]): { seconds: number; megabytes: number } {
  const sum = { seconds: 0, megabytes: 0 }
  for (const pid of pids) {
    const now = after.get(pid)
    if (now) {
      sum.seconds += now.seconds - (before.get(pid)?.seconds ?? 0)
      sum.megabytes += now.megabytes
    }
  }

  return sum
}
