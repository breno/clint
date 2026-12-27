# clint for Cursor/Grok Build

Scenes in `grok`, the terminal coding agent its docs call Grok Build. Grok
lets you draw in one place, the status line under the prompt, so that is where
a scene shows.

| Scene | In the status line | Words |
| --- | --- | --- |
| `xmas` | A strand of twinkling lights | "Jingling…" |
| `winter` | One row of drifting snow, which turns to rain in spells | "Brewing cocoa…" |
| `chatsubo` | A flickering bar sign and its reflection | "Jacking in…" |
| `inferno` | A bed of coals with slow heat in it | "Abandoning all hope…" |
| `swamp` | Cattails and lily pads in rippling water, and now and then a pair of eyes | "Wading in…" |
| `construct` | One row of green glyphs, which light up and fade | "Tracing the signal…" |

While Grok works, one of the scene's words stands beside the strip.
`clint words off` leaves it out, and the strip and Grok's own words stay.

The backdrop is not a plugin's to draw in Grok. `clint wrap grok` draws it
from outside: see the main README.

This is for the `grok` command. The docs call `cursor-agent` the legacy CLI;
it is not covered here.

## Install

It needs Node 22.18 or later on your `PATH`.

1. Install the plugin:

   ```
   grok plugin install https://github.com/breno/clint --trust
   ```

   This puts the repository in `~/.grok/installed-plugins/`, in the folder
   `clint-d9b738cf`: the repository's name, and eight letters and digits that
   Grok makes from the address. `--trust` says that you trust the plugin;
   without it Grok installs nothing, and says to run the command again with it.
   A second install does not update the first: Grok says the plugin is already
   installed. `grok plugin update clint` is its command for a newer copy. From a
   clone, `grok plugin install /path/to/clint --trust` does the same: name the
   repository's folder, not `adapters/grok/`. It copies all that is in the
   folder, any `node_modules` included, so a clone you develop in is a large one
   to copy.

2. Name the status line command. A plugin cannot set it, so add it to
   `~/.grok/config.toml` yourself:

   ```toml
   [ui.status_line]
   type = "command"
   command = "node ~/.grok/installed-plugins/clint-d9b738cf/adapters/grok/statusline.ts"
   refresh_interval = 1
   ```

   - Installed from another address, or from a clone, the folder has another
     name: `grok plugin details clint` prints it as `path:`. Write it out in
     full: `clint-*` could match somebody else's plugin too, and run its script
     instead.
   - `refresh_interval = 1` runs the command once a second, so the scene moves
     while Grok idles. Without that line the strip stands still between turns.
     Each run starts Node, which took 0.1 to 0.2 seconds of one core here.
   - While a turn runs, Grok runs the command about three times a second
     whatever the interval. To make each run quicker, start the command with
     `NODE_COMPILE_CACHE=~/.cache/clint`, a space, then `node` as above. Node
     then keeps its compiled copy of the scripts in that folder.
   - After the main README's quick install, the command can name its clone
     instead: `node ~/.local/share/clint/adapters/grok/statusline.ts`. The
     plugin then adds only `/clint`.
   - Grok reads the section when it starts, so restart it.

Nothing shows until you pick a scene, and Grok's welcome screen has no status
line: the strip shows once a session is open.

### If you already have a status line

A command takes the place of Grok's built-in status line (`type = "builtin"`):
Grok shows one or the other.

A command of your own stays: put it after the script, as you would type it. It
is given the same JSON and the same `COLUMNS`, and what it prints goes under
the strip. With no scene showing, it prints alone.

```toml
command = "node ~/.grok/installed-plugins/clint-d9b738cf/adapters/grok/statusline.ts ~/.grok/statusline.sh"
```

A command that is more than a program and its words, such as a pipe, goes in
`sh -c '...'`. Grok shows five lines at most, the strip's one or two among
them, and writes `… N more` in place of the rest.

## Use

```
/clint                                   what is showing, and how to switch
/clint scene <name|next|auto|off> [light|normal|heavy|storm]
/clint words <on|off>                    the scene's word beside the strip, or none
```

- `/clint` goes through the model. In Grok it is a skill: the model reads the
  command and runs it for you, so each use takes a turn and spends tokens, and
  Grok may ask you to approve the command it runs.
- The `/clint` skill tells the model to put only the words above into that
  command. Type or paste anything else after `/clint` and it runs the command
  with no words, which says what is showing.
- To switch at once, with no model and no tokens, start the line with `!`,
  which runs a terminal command: `!clint scene chatsubo` where `clint` is on
  your `PATH`, or else
  `!node ~/.grok/installed-plugins/clint-d9b738cf/cli/clint.ts scene chatsubo`.
- The scene is kept in `~/.config/clint/state.json` (under `$XDG_CONFIG_HOME`
  where that is set), where `clint wrap` reads it too. `clint scene xmas` in
  another terminal changes Grok's status line the next time Grok runs it.
- `light`, `normal`, `heavy` and `storm` set how thick the row of `winter` or
  `construct` is in the status line, and how thick the backdrop falls under
  `clint wrap`. It starts at `normal`.
- The strip is drawn for a dark terminal unless the terminal says it is a light
  one in `COLORFGBG`; `CLINT_THEME=light` or `CLINT_THEME=dark` settles it
  yourself. It is in 24-bit color where `COLORTERM` is `truecolor` or `24bit`
  and not inside GNU screen, which cannot show it, in the nearest of 256
  colors anywhere else, and in the terminal's own color with `NO_COLOR` set.

## What Grok does not allow

- A backdrop, or anything outside the status line. That is what
  `clint wrap grok` is for.
- A strip above the prompt. The status line is under it.
- Words on the spinner. Grok's own stay, and the scene's word shows in the
  status line.
- A status line set by a plugin, or by a repository. Only your own
  `~/.grok/config.toml` names the command.
- A long line. Grok keeps 1024 characters of each line, the codes that color it
  among them, and a strand of lights changes color every few cells. So on a
  wide terminal the strip is in the 256 colors, which take about half the
  room: the lights from about 150 columns, heavy snow or glyphs from about 190,
  a storm of either from about 105. Wider still, it ends early, whole to its
  last bulb: the lights at 198 columns, from a terminal of about 210, and a
  storm from about 180. The bar sign is short, and is never touched.
- A command of the plugin's own. Skills go through the model and spend tokens,
  as above.

## What was checked

On `grok` 2.0.25, on macOS, with a home folder of its own, no network and no
account:

- The plugin validates, installs from a git URL and from a folder, updates and
  uninstalls. From the public GitHub URL it installs with no GitHub key, into
  the folder named above, the same in two home folders. The name of the folder
  stays the same through an update, as seen with a git repository on disk.
  `grok inspect` lists its skills, and Grok's `/` menu shows `/clint`.
- The status line, in a session opened with `!`. Without an account Grok
  stayed on its sign-in screen, which has no status line, so it was given a
  made-up API key: with no network nothing was sent, and no model was asked
  anything. The strip drew in color at the row's width and moved once a
  second; the word showed while a `!` command ran and left when it ended; a
  kept command's line printed under the strip; on a terminal of 200 columns
  the lights were whole, in the 256 colors.
- `!node` with the installed `cli/clint.ts` and `scene winter heavy` switched
  the scene with no model, and the strip turned to snow.
- What Grok keeps of a line: 1024 characters and five lines, as its guide says.
- Under `clint wrap grok`, Grok's sign-in screen is the same as Grok's alone
  with no scene, cell for cell. With one, there and in a session with the
  status line showing, the flakes and the rain keep to its blank cells.

On `grok` 2.0.25, on Linux (Ubuntu) and macOS, not signed in, in a workflow:
the plugin validates, the status line command draws the strip and draws nothing
with the scene off, and under `clint wrap grok` the sign-in screen is as above,
with no key pressed.

The oldest `grok` that the main README says is enough, and the version before
it, were run by hand, not signed in.

Not checked:

- `/clint` itself, which needs a model: that it runs the one command, as
  written, from the folder the plugin is in.
- Signed in, and on a session Grok runs through its
  daemon, where its guide says the status line is not run again while a turn
  runs.
- By eye on a real terminal, a session on Linux, and Windows.
- `cursor-agent`, the legacy CLI.

## Remove

Take the `[ui.status_line]` section out of `~/.grok/config.toml`, or put your
own command back in it. Then `grok plugin uninstall clint`; here that left
`"clint"` in the `enabled` list under `[plugins]` in the same file, which is
yours to delete. The kept scene is in `~/.config/clint`, and Node's compiled
copies in `~/.cache/clint` if you named that folder: delete both.

## Develop

`statusline.ts` is the command Grok runs. `row.ts` is what Grok does its own
way: when a turn is running, and how long a line may be. The strip itself is
drawn by `adapters/agy/strip.ts`, and the `/clint` skill in `skills/` runs
`adapters/agy/switch.ts`, which hands the words to `clint scene`. The skill is
written by `node cli/dev/skills.ts`, from the list of scenes.

The manifest is `.grok-plugin/plugin.json` at the repository's root. Grok
installs a folder of a repository without the folders beside it, and these
scripts need `adapters/agy/`, `adapters/claude-code/hooks/` and `cli/`
from the same repository, so the plugin is the whole repository.

```
node --test adapters/grok/*.test.ts               from the repository's root
grok plugin validate .
echo '{"turn": {"started_at_ms": 1}}' | COLUMNS=100 node adapters/grok/statusline.ts
```

The last line draws the status line once, as Grok would while a turn runs, for
the scene that `clint scene` last set. To see it in Grok without installing,
name the clone's `adapters/grok/statusline.ts` in `command`.
