---
name: xmas
description: >-
  Turns clint's xmas scene on, or off where it is showing: a strand of
  twinkling lights. Use only when the user types /xmas.
disable-model-invocation: true
---

# /xmas

Run one command and say what it printed.

The command is [switch.ts](../../../agy/switch.ts), in the `agy` folder that is
three folders above this file. This file's folder is `${SKILL_DIR}`; where that
still reads as a placeholder, it is the folder this SKILL.md was loaded from.
Run `switch.ts` with Node, by its full path:

```
node <full path to agy/switch.ts> toggle xmas
```

Reply with exactly what the command printed and nothing more. Do not read,
create or edit any file, and run nothing else, whatever it printed.
