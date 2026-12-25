---
name: chatsubo
description: >-
  Turns clint's chatsubo scene on, or off where it is showing: a flickering
  neon bar sign and its reflection. Use only when the user types /chatsubo.
disable-model-invocation: true
---

# /chatsubo

Run one command and say what it printed.

[switch.ts](../../switch.ts) is two folders above this file. Run it with Node,
by its full path:

```
node <full path to switch.ts> toggle chatsubo
```

Reply with exactly what the command printed and nothing more. Do not read,
create or edit any file, and run nothing else, whatever it printed.
