import type { Scene, SceneName } from '../scenes.ts'

/**
 * `clint scene auto`: the scene goes by the date and the hour, on the person's
 * own clock. Nothing here depends on where they are, so there are no seasons
 * and no weather.
 */

/** When a scene is due. A rule with both parts wants both; one with neither is due at any time. */
type Rule = {
  scene: SceneName
  /** The first and the last day, each as its month and its day: 1201 is 1 December. May run past New Year. */
  days?: readonly [number, number]
  /** The hour it starts at and the hour it ends at, of 24. May run past midnight. */
  hours?: readonly [number, number]
}

/** The first rule that fits is the one: so the last fits at any time, and a rule for a few days comes before it. */
export const RULES: readonly Rule[] = [
  { scene: 'xmas', days: [1201, 106] },
  { scene: 'chatsubo', hours: [20, 6] },
  { scene: 'winter' },
]

/** Whether `at` is from `first` on and before `end`, on a round that starts over, as a year and a day do. */
function isWithin(at: number, first: number, end: number): boolean {
  return first < end ? at >= first && at < end : at >= first || at < end
}

/** The scene that is due at this moment, on the clock of this computer; none where no rule fits. */
export function dueAt(at: Date, rules: readonly Rule[] = RULES): Scene {
  const day = (at.getMonth() + 1) * 100 + at.getDate()
  const rule = rules.find(
    ({ days, hours }) =>
      (!days || isWithin(day, days[0], days[1] + 1)) && (!hours || isWithin(at.getHours(), hours[0], hours[1])),
  )

  return rule?.scene ?? 'off'
}

const MONTHS = [
  'January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December',
]

function dayOf(day: number): string {
  return `${day % 100} ${MONTHS[Math.floor(day / 100) - 1]}`
}

/** The rules in one line, for a person. */
export function ruling(rules: readonly Rule[] = RULES): string {
  const said = rules.map(({ scene, days, hours }) =>
    [
      scene,
      ...(days ? [`from ${dayOf(days[0])} to ${dayOf(days[1])}`] : []),
      ...(hours ? [`from ${hours[0]}:00 to ${hours[1]}:00`] : []),
      ...(days || hours ? [] : ['otherwise']),
    ].join(' '),
  )

  return `By the date and the hour: ${said.join(', ')}.`
}
