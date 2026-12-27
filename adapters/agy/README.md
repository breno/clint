# clint for Antigravity CLI

Scenes in `agy`, Google's terminal coding agent. agy lets a plugin draw in one
place, the status line under the prompt, so that is where a scene shows.

| Scene | In the status line | Words |
| --- | --- | --- |
| `xmas` | A strand of twinkling lights | "Jingling…" |
| `winter` | One row of drifting snow, which turns to rain in spells | "Brewing cocoa…" |
| `chatsubo` | A flickering bar sign and its reflection | "Jacking in…" |
| `inferno` | A bed of coals with slow heat in it | "Abandoning all hope…" |
| `swamp` | Cattails and lily pads in rippling water, and now and then a pair of eyes | "Wading in…" |
| `construct` | One row of green glyphs, which light up and fade | "Tracing the signal…" |

While agy works, one of the scene's words stands beside the strip.
`clint words off` leaves it out, and the strip and agy's own words stay.

The backdrop is not a plugin's to draw in agy. `clint wrap agy` draws it from
outside: see the main README.

## Install

It needs Node 22.18 or later on your `PATH`.

1. Install the plugin:

   ```
   agy plugin install https://github.com/breno/clint
   ```

   This copies the repository to `~/.gemini/config/plugins/clint`. From a clone,
   `agy plugin install /path/to/clint` does the same: name the repository's
   folder, not `adapters/agy/`. It copies all that is in the folder, any
   `node_modules` included, so a clone you develop in is a large one to copy.

2. Name the status line command. A plugin cannot set it, so add it to
   `~/.gemini/antigravity-cli/settings.json` yourself:

   ```json
   {
     "statusLine": {
       "type": "command",
       "command": "node ~/.gemini/config/plugins/clint/adapters/agy/statusline.ts",
       "stack_with_default": true
     }
   }
   ```

   - `stack_with_default` keeps agy's own status line and puts the strip under
     it. Without it the strip takes its place.
   - Inside agy, `/statusline` followed by the command sets it without opening
     the file.
   - agy runs the command up to three times a second. To make each run
     quicker, start the command with `NODE_COMPILE_CACHE=~/.cache/clint`, a
     space, then `node` as above. Node then keeps its compiled copy of the
     scripts in that folder, which roughly halved a run here.
   - After the main README's quick install, the command can name its clone
     instead: `node ~/.local/share/clint/adapters/agy/statusline.ts`. The
     plugin then adds only `/clint`.

Nothing shows until you pick a scene.

### If you already have a status line command

Put it after the script, as you would type it. It is given the same JSON, and
what it prints goes under the strip. With no scene showing, it prints alone.

```json
"command": "node ~/.gemini/config/plugins/clint/adapters/agy/statusline.ts ~/.gemini/antigravity-cli/statusline.sh"
```

A command that is more than a program and its words, such as a pipe, goes in
`sh -c '...'`.

## Use

```
/clint                                   what is showing, and how to switch
/clint scene <name|next|auto|off> [light|normal|heavy|storm]
/clint words <on|off>                    the scene's word beside the strip, or none
```

- `/clint` goes through the model. In agy it is a skill: the model reads the
  command and runs it for you, so each use takes a turn and spends tokens, and
  agy may ask you to approve the command it runs.
- The `/clint` skill tells the model to put only the words above into that
  command. Type or paste anything else after `/clint` and it runs the command
  with no words, which says what is showing.
- To switch at once, with no model and no tokens, start the line with `!`,
  which runs a terminal command: `!clint scene chatsubo` where `clint` is on
  your `PATH`, or else
  `!node ~/.gemini/config/plugins/clint/cli/clint.ts scene chatsubo`.
- The scene is kept in `~/.config/clint/state.json` (under `$XDG_CONFIG_HOME`
  where that is set), where `clint wrap` reads it too. `clint scene xmas` in
  another terminal changes agy's status line the next time agy runs it.
- `light`, `normal`, `heavy` and `storm` set how thick the row of `winter` or
  `construct` is in the status line, and how thick the backdrop falls under
  `clint wrap`. It starts at `normal`.
- The strip is drawn for a dark terminal unless the terminal says it is a light
  one in `COLORFGBG`; `CLINT_THEME=light` or `CLINT_THEME=dark` settles it
  yourself. It is in 24-bit color where `COLORTERM` is `truecolor` or `24bit`
  and not inside GNU screen, which cannot show it, in the nearest of 256
  colors anywhere else, and in the terminal's own color with `NO_COLOR` set.

## What agy does not allow

- A backdrop, or anything outside the status line. That is what `clint wrap agy`
  is for.
- A strip above the prompt. The status line is under it.
- Words on the spinner. agy's own stay, and the scene's word shows in the
  status line.
- A clock. agy runs the status line again when its state changes, at most
  every 300 ms, and each run draws the frame for that moment. While agy idles,
  the strip stands still.
- A command of the plugin's own. Skills go through the model and spend tokens,
  as above.

## What was checked

On agy 1.6.4, on macOS, not signed in:

- The plugin validates, and installs from the public GitHub URL with no GitHub
  key.
- The status line draws in color, at the terminal's width, on agy's sign-in
  screen. Idle there, agy ran the command again only when the window changed
  size: a change of scene showed then, and not before.
- Under `clint wrap agy` that screen is the same as agy's alone with no scene,
  and with one the flakes keep to its blank cells.

On agy 1.6.4, on Linux (Ubuntu) and macOS, not signed in, in a workflow: the
plugin validates with `--strict`, the status line command draws the strip and
draws nothing with the scene off, and under `clint wrap agy` the sign-in screen
is as above.

The oldest agy that the main README says is enough, and the version before it,
were run by hand, not signed in.

Not checked:

- In a signed-in session: `/clint` and `!`, the word while agy works,
  `stack_with_default` and `/statusline`.
- By eye on a real terminal.
- On Windows, where agy runs the command through `cmd` and it would need its
  paths written out.

## Remove

`/statusline delete` in agy, then `agy plugin uninstall clint`. The kept scene
is in `~/.config/clint`, and Node's compiled copies in `~/.cache/clint` if you
named that folder: delete both.

## Develop

`statusline.ts` is the command agy runs. `strip.ts` draws a scene at a moment as
lines of colored text, from the cells the scenes in `adapters/claude-code/hooks/`
make. `switch.ts` is what the `/clint` skill in `skills/` runs: it hands the
words to `clint scene`. The skill is written by `node cli/dev/skills.ts`, from
the list of scenes.

The manifest is `.antigravity-plugin/plugin.json` at the repository's root. agy
installs the folder that holds the manifest, and these scripts need
`adapters/claude-code/hooks/` and `cli/` from the same repository, so the
plugin is the whole repository.

```
node --test adapters/agy/*.test.ts                from the repository's root
agy plugin validate --strict .
echo '{"terminal_width": 80, "agent_state": "working"}' | node adapters/agy/statusline.ts
```

The last line draws the status line once, as agy would, for the scene that
`clint scene` last set. To see it in agy without installing, name the clone's
`adapters/agy/statusline.ts` in `statusLine.command`.
