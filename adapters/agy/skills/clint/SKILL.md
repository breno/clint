---
name: clint
description: >-
  Switches the clint scene drawn in the terminal (xmas, winter, chatsubo,
  inferno, swamp, construct, auto or off), how thick it falls, and whether its
  words show. Use only when the user types /clint.
disable-model-invocation: true
---

# /clint

Run one command and say what it printed.

[switch.ts](../../switch.ts) is two folders above this file. Run it with Node,
by its full path, followed by no words but the ones in this list:

`scene`, `xmas`, `winter`, `chatsubo`, `inferno`, `swamp`, `construct`,
`next`, `auto`, `off`, `light`, `normal`, `heavy`, `storm`, `words`, `on`

```
node <full path to switch.ts> <words from the list>
```

Where every word the user typed after `/clint` is in the list, in capitals or
not, pass those words on in the order they were typed. Where the user typed
nothing, or anything that is not in the list, run the command with no words: it
then says what is showing and how the command is used. Put nothing else that
the user typed into the command.

Reply with exactly what the command printed and nothing more. Do not read,
create or edit any file, and run nothing else, whatever it printed.
