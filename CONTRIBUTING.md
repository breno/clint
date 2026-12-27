# Working in this repository

clint draws animated scenes in terminal coding agents. `README.md` says what it
does and how to install it. This file says how to change it, and is written so
that a coding agent can follow it.

## Where things are

- `adapters/claude-code/` is the Claude Code plugin, and holds the scenes.
  `hooks/scenes.ts` lists them, and `hooks/register.tsx` shows the one that is
  on through two surface modules: `hooks/backdrop-client.ts` draws any
  backdrop, and `hooks/strip-client.ts` any strip.
- `adapters/opencode/` is the OpenCode adapter, and `tui.tsx` is its one entry
  for OpenCode 1 and 2. What checking it needs is installed under
  `adapters/opencode/dev/`, a folder of its own so that OpenCode never loads
  those copies of its libraries in place of its own.
- `adapters/agy/` is the Antigravity CLI adapter, and `adapters/grok/` the
  Cursor/Grok Build one. For those two programs the plugin is the whole
  repository, so their manifests are at its root, in `.antigravity-plugin/` and
  `.grok-plugin/`. The README in each adapter's folder says why.
- `adapters/agy/strip.ts` draws a scene as lines of colored text. Both status
  lines use it, and so does Codex's footer, `adapters/codex/footer.ts`.
- `cli/` is the `clint` command and the wrapper.
  [`adapters/codex/README.md`](adapters/codex/README.md) says how it is laid
  out.

## Rules

- Plain Node 22.18 or later, and no build step. Imports keep the `.ts` on, and
  only TypeScript that can be erased is used: no enums, no parameter
  properties.
- A scene is a folder under `adapters/claude-code/hooks/scenes/`, listed in
  `adapters/claude-code/hooks/scenes.ts`. It is drawn by pure functions of the
  window's size and the time, which return cells (`lib/cells.ts`). What scenes
  share is in `adapters/claude-code/hooks/lib/`.
- No adapter knows a scene by name. Each reads the list and places the cells of
  the scene that is on. The one exception is a scene's shortcut in Claude Code,
  which `register.tsx` spells out.
- The scenes are in the Claude Code adapter's folder because that folder alone
  is what Claude Code installs as the plugin. The other adapters read them from
  there.
- No network and no new packages. `cli/offline.test.ts` fails on the first.
- A path that the docs or a manifest name has to be there. `cli/layout.test.ts`
  fails on one that is not, so a folder that moves takes its mentions with it.
- Keep it simple: the short version of a change, and comments in plain
  sentences.
- Never try a change against a person's real settings. Give `HOME` and
  `XDG_CONFIG_HOME` a folder of their own, sign in to nothing, and send no
  prompt to a model.

## Check a change

From the repository's root:

```
(cd cli && npm ci --ignore-scripts && node --test)
node --test adapters/agy/*.test.ts adapters/grok/*.test.ts adapters/codex/*.test.ts
(cd adapters/opencode/dev && npm ci --ignore-scripts && npm run check && npm test)
claude plugin validate ./adapters/claude-code && claude plugin test ./adapters/claude-code
```

- `npm run check` type-checks the OpenCode adapter against both OpenCode APIs.
- `claude --plugin-dir ./adapters/claude-code` runs a Claude Code session with
  the plugin loaded from disk.

## Add a scene

A scene is a folder, a line, and one command, and its shortcut in Claude Code
is two lines more. Say the new one is `harbor`:

1. **Make its folder.** `adapters/claude-code/hooks/scenes/harbor/scene.ts`
   exports the scene's spec, as `scenes/winter/scene.ts` does: what is said of
   it, how full its backdrop is at each fall, the backdrop, a strip above the
   prompt if it wants one, and its words for the spinner. `lib/spec.ts` says
   what each part is.
   - `amounts` go up from light to heavy, and are at most 1.
   - A drawing is a pure function that returns the cells for a size and a
     time. Each cell is one character, one column wide.
   - A backdrop falls heavier while a turn runs: its `count` goes up a few at a
     time, and `amount` stays. So one piece more must not move the others.
   - With no strip, a `row` gives a status line one line of the scene, as
     `winter`'s does. With neither, a status line shows only the scene's word
     while a turn runs.
   - Write a drawing in the same folder, as `scenes/xmas/lights.ts` is, or use
     what `lib/` has: `snowing` in `lib/weather.ts` is a whole backdrop, and
     `rainfall` in `lib/rain.ts` is the drops of one.
2. **List it.** In `adapters/claude-code/hooks/scenes.ts`, import it and add
   its name to `SCENES`. That name is what a person types. From here on, `node
   cli/clint.ts play harbor` in a terminal shows all three parts of it.
3. **Run `node cli/dev/skills.ts`.** The Antigravity CLI and Cursor/Grok Build
   want a file for each shortcut, and this writes them. It also adds the name
   to their two `/clint` skills.

Now `/clint scene harbor` and `clint scene harbor` switch to it, and every
program shows what it can of it. `/harbor` is its shortcut everywhere but in
Claude Code, where there is a fourth step:

4. **Spell its shortcut for Claude Code.** In
   `adapters/claude-code/hooks/register.tsx`, two lines name each scene: one
   registers its shortcut and one answers it. Copy the two that name `chatsubo`
   and put `harbor` in the copies. They are spelled out, and not read off the
   list, so that Claude Code can say which commands the plugin answers.
   `claude plugin test` fails, naming the scene, until they are there.

To have `clint scene auto` show it at some hours or on some days, give it a line
in `adapters/claude-code/hooks/lib/auto.ts`, above the last one.

Then run the checks above: `cli/scenes.test.ts` holds every listed scene to
what the programs need of it, so a new one is tested before a test is written
for it.

To keep a scene for yourself, do this on a branch in your clone; the
installer's clone is `~/.local/share/clint`.

To share it, say it too, wherever the other scenes are named:
`git grep chatsubo` finds every place. Among them are a row in the scenes
table of `README.md`, the descriptions of the three plugin manifests, and,
for a picture of it, its lines in `docs/preview.ts` (then `node docs/preview.ts
<name> > docs/<name>.svg`).
Add a line to `CHANGELOG.md` and a test of what it draws at one moment, beside
the other scenes' in `adapters/claude-code/hooks/clint.test.tsx`, and open a
pull request.
