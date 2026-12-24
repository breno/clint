import type { ClientModule, RenderElement } from 'claude-code'

import { running } from '../lib/field'
import type { Running } from '../lib/field'

const FRAME_MS = 400
/** One sag of the wire, high to low and back. The bulb hangs from its lowest point. */
const SAG = '\u23ba\u23bb\u23bc\u23bd\u23bc\u23bb'
const LOWEST = 3
const BULB = '\u25cf'
const WIRE = '#3f7d4a'

/** Each color from glowing to nearly out. */
const BULBS = [
  ['#ff4b4b', '#c23a3a', '#7a2c2c'],
  ['#ffd24a', '#c49d35', '#786224'],
  ['#4be36b', '#36a34d', '#256634'],
  ['#5aa9ff', '#417bbb', '#2b4d74'],
  ['#ff7ad9', '#bd5aa1', '#743a63'],
] as const

/** 0 is glowing, 2 nearly out. Every bulb keeps its own slow time, so the strand never flashes as one. */
export function shadeOf(bulb: number, tick: number): 0 | 1 | 2 {
  const speed = 0.45 + ((bulb * 7) % 5) * 0.09
  const glow = Math.sin(tick * speed + bulb * 2.4)

  return glow > -0.1 ? 0 : glow > -0.7 ? 1 : 2
}

const Lights: ClientModule<null, Running> = (_, surface) => {
  const { Box, Text } = surface.elements
  const tick = running(surface, FRAME_MS) / FRAME_MS

  const wire: (string | RenderElement)[] = []
  const bulbs: (string | RenderElement)[] = []
  const sags = Math.floor(surface.columns / SAG.length)
  for (let index = 0; index < sags; index++) {
    const shade = surface.isMotionReduced ? 0 : shadeOf(index, tick)
    const color = (BULBS[index % BULBS.length] ?? BULBS[0])[shade]
    // A glowing bulb lights the wire it hangs from.
    wire.push(
      SAG.slice(0, LOWEST),
      Text({ color: shade === 0 ? color : WIRE, children: SAG.charAt(LOWEST) }),
      SAG.slice(LOWEST + 1),
    )
    bulbs.push(
      ' '.repeat(LOWEST),
      Text({ color, children: BULB }),
      ' '.repeat(SAG.length - LOWEST - 1),
    )
  }
  if (sags === 0) {
    return Box({})
  }

  return Box({
    flexDirection: 'column',
    children: [
      Text({ color: WIRE, wrap: 'truncate', children: wire }),
      Text({ wrap: 'truncate', children: bulbs }),
    ],
  })
}

export default Lights
