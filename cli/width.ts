/**
 * One column wide on every terminal: letters, signs, arrows, lines and blocks,
 * braille, half-width katakana, the private icons of a patched font. Not the trigrams and the like,
 * such as U+2630, which Unicode 16 made two columns wide.
 */
const NARROW =
  /^[ -~\u00a0-\u00ac\u00ae-\u02ff\u0370-\u0482\u048a-\u052f\u1e00-\u1fff\u2010-\u2027\u2030-\u205e\u2070-\u20bf\u2100-\u2328\u232b-\u262f\u2638-\u2689\u2690-\u2bff\ue000-\uf8ff\uff66-\uff9d]$/u
/** Two columns wide on every terminal: Chinese, Japanese, Korean, and what is written full width among them. */
const WIDE = /^[\u2e80-\u2fd5\u3000-\u3029\u3030-\u303e\u3041-\u3096\u309b-\u31ba\u31f0-\u3247\u3250-\u4dbf\u4e00-\u9fff\uac00-\ud7a3\uf900-\ufaff\uff01-\uff60\uffe0-\uffe6]$/u
/** The emoji old enough that every terminal gives them two columns. The skin tones among them join the one before. */
const EMOJI = /^[\u2100-\u2bff\u{1f300}-\u{1f3fa}\u{1f400}-\u{1f64f}\u{1f680}-\u{1f6cc}\u{1f910}-\u{1f91e}]$/u
const IS_EMOJI = /^\p{Emoji_Presentation}$/u
const IS_NONE = /^\p{Cn}$/u
/** What was found of each character met so far: a program has few of them, and prints them often. */
const known = new Map<number, 1 | 2 | undefined>()

/**
 * The columns a character takes, where every terminal agrees on it. Nothing
 * for the rest: those that join the one before, the newer emoji, what is not a
 * character at all.
 */
export function widthOf(code: number): 1 | 2 | undefined {
  if (!known.has(code)) {
    known.set(code, measured(code))
  }

  return known.get(code)
}

function measured(code: number): 1 | 2 | undefined {
  if (code > 0x10ffff) {
    return undefined
  }
  const text = String.fromCodePoint(code)
  if (IS_NONE.test(text)) {
    return undefined
  }
  if (IS_EMOJI.test(text)) {
    return EMOJI.test(text) ? 2 : undefined
  }

  return NARROW.test(text) ? 1 : WIDE.test(text) ? 2 : undefined
}
