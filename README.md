# clint

Scenes for your coding agent's terminal. A scene is a backdrop that falls in the
cells the interface leaves blank, a strip above the prompt, and its own words on
the spinner. One scene shows at a time.

| Scene | Backdrop | Above the prompt | Words |
| --- | --- | --- | --- |
| `xmas` | Steady snow | A strand of twinkling lights | "Jingling", "Sleighed" |
| `winter` | Snow that turns to rain in spells, and back | Nothing | "Brewing cocoa", "Snowed in" |
| `chatsubo` | Neon rain, with a band of static rolling down now and then | A flickering bar sign and its reflection | "Jacking in", "Flatlined" |

`chatsubo` is a nod to the bar in William Gibson's *Neuromancer*.

How much of a scene shows depends on what each program lets a plugin draw:

| In | Backdrop | Strip | Words | Switch with |
| --- | --- | --- | --- | --- |
| Claude Code | Yes, in the fullscreen layout | Above the prompt | On the spinner | `/clint` |
| OpenCode | Yes | Above the prompt, or along the foot of the window | No | `/clint` |
| Antigravity CLI | With `clint wrap agy` | In the status line | In the status line | `/clint`, or `!clint scene ...` |
| Codex | With `clint codex` | No | No | `!clint scene ...` |
| Any other terminal program | With `clint wrap <command>` | No | No | `clint scene ...` in another terminal |

## Install

### Claude Code

At the prompt of a terminal session:

```
/plugin install clint --marketplace breno/clint
```

Or from a shell:

```
claude plugin install clint --marketplace breno/clint
```

Answer `y` to add the marketplace, then pick a scope.

### OpenCode

Clone this repository anywhere, then name its `opencode` folder in OpenCode's
config, by its full path.

OpenCode 2, in `~/.config/opencode/cli.json`:

```json
{
  "plugins": ["/full/path/to/clint/opencode"]
}
```

OpenCode 1, in `~/.config/opencode/tui.json`:

```json
{
  "$schema": "https://opencode.ai/tui.json",
  "plugin": ["/full/path/to/clint/opencode"]
}
```

Start OpenCode again. Checked on OpenCode 1.19.4 and 2.6.7.

### The `clint` command

Codex and Antigravity CLI switch scenes with it, and it draws the backdrop
around any terminal program. It needs Node 22.18 or later, on macOS or Linux.

```
git clone https://github.com/breno/clint
cd clint/cli
npm install
ln -s "$PWD/bin/clint" ~/.local/bin/clint
```

- `npm install` fetches the two libraries `clint wrap` draws with, into
  `cli/node_modules`. `clint scene` needs neither.
- The last line puts `clint` on your `PATH`: link it into any folder that is on
  it.

### Codex

Codex gives a plugin nowhere to draw, so the backdrop is painted around it from
outside:

```
clint scene chatsubo
clint codex
```

`alias codex='clint codex'` in your shell's profile does it every time. Checked
on Codex 0.166.0. More in [`codex/README.md`](codex/README.md).

### Antigravity CLI

```
agy plugin install https://github.com/breno/clint
```

Then name the status line command in `~/.gemini/antigravity-cli/settings.json`,
which a plugin cannot do for you:

```json
{
  "statusLine": {
    "type": "command",
    "command": "node ~/.gemini/config/plugins/clint/agy/statusline.ts",
    "stack_with_default": true
  }
}
```

For the backdrop as well, start it as `clint wrap agy`. Checked on agy 1.6.4,
not signed in; `clint wrap` has not been tried on agy itself. More in
[`agy/README.md`](agy/README.md), including how to keep a status line command
you already have.

In every program, nothing shows until you pick a scene.

## Use

```
/clint                                   what is showing, and the scenes
/clint scene <xmas|winter|chatsubo|off> [light|normal|heavy]
/xmas, /winter, /chatsubo                shortcuts: that scene on or off
```

- The scene and how thick it falls are kept for the next session.
- Everything rests while the window is in the background.

In Claude Code:

- The backdrop shows in the fullscreen layout only (`/tui fullscreen`). The strip
  and the words show in either layout.
- During a long turn the spinner moves on to the scene's next word every 30
  seconds.
- Nothing moves for someone who asked for reduced motion.

In OpenCode:

- `/clint` opens a list to pick from. OpenCode 2 also takes the words, as in
  `/clint scene chatsubo heavy`; OpenCode 1 has the list only.
- The backdrop falls on the open background, and keeps off the sidebar, the
  prompt and any dialog.
- The strip sits above the prompt in OpenCode 2, and along the foot of the
  window in OpenCode 1.
- There are no words: OpenCode has no spinner word to change.

In Codex and Antigravity CLI:

- `clint scene <xmas|winter|chatsubo|off> [light|normal|heavy]` switches, from
  any terminal. Inside either program, start the line with `!` to run it where
  you are: `!clint scene winter heavy`.
- A program running under `clint wrap` shows the change within about a second.
- In Antigravity CLI, `/clint`, `/xmas`, `/winter` and `/chatsubo` work too.
  They go through the model, so each takes a turn.
- These two share one kept scene, in `~/.config/clint/state.json`. Claude Code
  and OpenCode each keep their own.

## Develop

Every scene is drawn by pure functions of the window's size and the time, in
`claude-code/hooks/lib/`. Each returns cells, and knows nothing of the program
that shows them: `weather.ts` (snow and its rain), `street.ts` (neon rain and
static), `neon.ts` (the bar sign), `lights.ts` (the strand). The adapters only
place those cells.

The Claude Code plugin is in `claude-code/`. A scene is an entry in
`hooks/scenes.ts` plus the surface modules that draw it, named in
`hooks/register.tsx`.

```
claude --plugin-dir ./claude-code        run a session with it loaded from disk
claude plugin validate ./claude-code
claude plugin test ./claude-code
```

The OpenCode adapter is in `opencode/`. `tui.tsx` is the one entry for both
lines of OpenCode, `paint.ts` paints cells into a finished frame, and `scene.ts`
picks the cells for what is showing. What checking it needs is installed under
`opencode/dev/`, a folder of its own so that OpenCode never loads those copies
of its libraries in place of its own.

```
cd opencode/dev
npm install
npm run check                            type-check against both OpenCode APIs
npm test
```

The `clint` command is in `cli/`. `clint.ts` is the command line and `state.ts`
keeps the scene; the rest is the wrapper, which follows the program's screen
with a terminal emulator to know which cells are blank, and takes the scene
away before anything can move it. [`codex/README.md`](codex/README.md) says how
it is laid out.

```
cd cli
npm install
node --test
```

The Antigravity adapter is in `agy/`: `statusline.ts` is the command agy runs,
`strip.ts` draws a scene as lines of colored text, and the skills in `skills/`
hand their words to `clint scene`. Its manifest is at the repository's root, in
`.antigravity-plugin/`, since agy installs the folder that holds the manifest.

```
node --test agy/*.test.ts                from the repository's root
```

## License

MIT. See `LICENSE`.
