---
name: clint
description: >-
  Switches the clint scene drawn in the terminal (xmas, winter, chatsubo or
  off) and how thick it falls. Use only when the user types /clint.
argument-hint: scene <xmas|winter|chatsubo|off> [light|normal|heavy]
disable-model-invocation: true
---

# /clint

Run one command and say what it printed.

The command is [switch.ts](../../../agy/switch.ts), in the `agy` folder that is
three folders above this file. This file's folder is `${SKILL_DIR}`; where that
still reads as a placeholder, it is the folder this SKILL.md was loaded from.
Run `switch.ts` with Node, by its full path, followed by the words the user
typed after `/clint`, just as they typed them:

```
node <full path to agy/switch.ts> $ARGUMENTS
```

With no words after `/clint`, run it with none: it then says what is showing
and how the command is used.

Reply with exactly what the command printed and nothing more. Do not read,
create or edit any file, and run nothing else, whatever it printed.
