import assert from 'node:assert/strict'
import { createInterface } from 'node:readline'
import { PassThrough } from 'node:stream'
import { test } from 'node:test'

import { terminalOf, type } from './rig.ts'
import { widthOf } from './width.ts'

test('a width that is told is the one the emulator gives, for every character there is', () => {
  const terminal = terminalOf(10, 2)
  const wrong: string[] = []
  let told = 0
  for (let code = 0xa0; code < 0x20000; code++) {
    const width = code >= 0xd800 && code <= 0xdfff ? undefined : widthOf(code)
    if (width === undefined) {
      continue
    }
    told++
    type(terminal, `\x1b[H${String.fromCodePoint(code)}`)
    if (terminal.buffer.active.cursorX !== width) {
      wrong.push(`U+${code.toString(16)} is ${terminal.buffer.active.cursorX}, not ${width}`)
    }
  }

  assert.deepEqual(wrong, [])
  assert.ok(told > 40_000, `${told} told`)
})

test('and the one today’s Unicode gives, as Node carries it', () => {
  // The emulator goes by an older Unicode, and some characters have grown since. Node tells a width only through this.
  const line = createInterface({ input: new PassThrough(), output: new PassThrough(), terminal: true, prompt: '' })
  const today = (code: number): number => {
    line.write(null, { ctrl: true, name: 'u' })
    line.write(String.fromCodePoint(code))

    return line.getCursorPos().cols
  }
  // A Node from before Unicode 16 would find nothing wrong here.
  assert.equal(today(0x2630), 2)
  const wrong: string[] = []
  for (let code = 0xa0; code < 0x20000; code++) {
    const width = code >= 0xd800 && code <= 0xdfff ? undefined : widthOf(code)
    if (width !== undefined && today(code) !== width) {
      wrong.push(`U+${code.toString(16)} is ${today(code)}, not ${width}`)
    }
  }
  line.close()

  assert.deepEqual(wrong, [])
})

test('what terminals differ on has no width here', () => {
  // An accent on its own, a joiner, a variation, a skin tone, a flag's half, a newer emoji, a trigram, a soft hyphen, half of nothing.
  for (const code of [0x301, 0x200d, 0xfe0f, 0x1f3fb, 0x1f1e6, 0x1f7e2, 0x1fae0, 0x2630, 0x268f, 0xad, 0x9b, 0xfffd]) {
    assert.equal(widthOf(code), undefined, `U+${code.toString(16)}`)
  }
  for (const [text, width] of Object.entries({ a: 1, '\u00e9': 1, '\u2500': 1, '\u276f': 1, '\u4e2d': 2, '\u2705': 2, '\u{1f916}': 2 })) {
    assert.equal(widthOf(text.codePointAt(0) ?? 0), width, text)
  }
})
