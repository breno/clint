---
name: clint
description: >-
  Switches the clint scene drawn in the terminal (xmas, winter, chatsubo or
  off) and how thick it falls. Use only when the user types /clint.
disable-model-invocation: true
---

# /clint

Run one command and say what it printed.

[switch.ts](../../switch.ts) is two folders above this file. Run it with Node,
by its full path, followed by the words the user typed after `/clint`, just as
they typed them:

```
node <full path to switch.ts> <the user's words>
```

With no words after `/clint`, run it with none: it then says what is showing
and how the command is used.

Reply with exactly what the command printed and nothing more. Do not read,
create or edit any file, and run nothing else, whatever it printed.
