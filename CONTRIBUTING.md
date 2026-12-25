# Working in this repository

clint draws animated scenes in terminal coding agents. `README.md` says what it
does and how to install it. This file says how to change it, and is written so
that a coding agent can follow it.

## Rules

- Each program's adapter is a folder under `adapters/`. The `clint` command and
  the wrapper are in `cli/`.
- Plain Node 22.18 or later, and no build step. Imports keep the `.ts` on, and
  only TypeScript that can be erased is used: no enums, no parameter
  properties.
- A scene is drawn by pure functions of the window's size and the time, in
  `adapters/claude-code/hooks/lib/`. They return cells (`lib/cells.ts`). Nothing
  there knows which program draws it; each adapter only places the cells.
- No network and no new packages. `cli/offline.test.ts` fails on the first.
- A path that the docs or a manifest name has to be there. `cli/layout.test.ts`
  fails on one that is not, so a folder that moves takes its mentions with it.
- Keep it simple: the short version of a change, and comments in plain
  sentences.
- Never try a change against a person's real settings. Give `HOME` and
  `XDG_CONFIG_HOME` a folder of their own, sign in to nothing, and send no
  prompt to a model.

## Check a change

```
cd cli && npm ci --ignore-scripts && node --test
node --test adapters/agy/*.test.ts adapters/grok/*.test.ts                 from the root
cd adapters/opencode/dev && npm ci --ignore-scripts && npm run check && npm test
claude plugin validate ./adapters/claude-code && claude plugin test ./adapters/claude-code
```

## Add a scene

A scene is a name, words for the spinner, a backdrop, and a strip if it wants
one. Say the new one is `harbor`:

1. **Name it.** Add `'harbor'` to `SceneName` in
   `adapters/claude-code/types/index.d.ts`, and an entry to `SCENES` in
   `adapters/claude-code/hooks/scenes.ts`: what `/clint` says of it, how full
   its backdrop is at each fall, its strip's rows (0 for none), and its words.
   The type-check then names every other place that wants an entry.
2. **Draw it.** Write a pure function in `adapters/claude-code/hooks/lib/` that
   returns the cells for a size and a time, as `snow.ts`, `rain.ts` and
   `neon.ts` do; a backdrop can also reuse `weather` or `street` with inks of
   its own. Give it a branch in `backdropOf`, and in `stripOf` if it has a
   strip, in `lib/showing.ts`. That alone shows it in OpenCode, under `clint
   wrap`, and in the status lines. A scene with no strip shows only its word in
   a status line, unless `adapters/agy/strip.ts` gives it a row, as it does for
   `winter`.
3. **Claude Code.** Add a client module in `adapters/claude-code/hooks/harbor/`
   for each drawing, like `xmas/lights-client.ts`, and name it in the `Underlay`
   and `AbovePrompt` hooks of `register.tsx`. Add its shortcut there too: one
   `$.command.register` and one `on('command.run', ...)`.
4. **OpenCode.** Add its line to `ABOUT` in `adapters/opencode/scene.ts`.
5. **Antigravity CLI and Cursor/Grok Build.** Copy `adapters/agy/skills/xmas`
   and `adapters/grok/skills/xmas` for its shortcut, and add its name to the two
   `clint` skills.
6. **Say it.** The usage lines in `cli/clint.ts` and `adapters/agy/switch.ts`,
   the scenes table in `README.md`, a panel in `docs/preview.ts` (then `node
   docs/preview.ts > docs/preview.svg`), and a line in `CHANGELOG.md`.
7. **Test it.** What it draws at one moment, beside the other scenes in
   `adapters/claude-code/hooks/clint.test.tsx`, `adapters/agy/strip.test.ts` and
   `adapters/opencode/scene.test.ts`. Then run the checks above.

To keep a scene for yourself, do this on a branch in your clone; the
installer's clone is `~/.local/share/clint`. To share it, open a pull request.
