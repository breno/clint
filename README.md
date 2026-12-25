# clint

Scenes for your coding agent's terminal. A scene is a backdrop that falls in the
cells the interface leaves blank, a strip above the prompt, and its own words on
the spinner. One scene shows at a time. It runs in Claude Code and in OpenCode.

| Scene | Backdrop | Above the prompt | Words |
| --- | --- | --- | --- |
| `xmas` | Steady snow | A strand of twinkling lights | "Jingling", "Sleighed" |
| `winter` | Snow that turns to rain in spells, and back | Nothing | "Brewing cocoa", "Snowed in" |
| `chatsubo` | Neon rain, with a band of static rolling down now and then | A flickering bar sign and its reflection | "Jacking in", "Flatlined" |

`chatsubo` is a nod to the bar in William Gibson's *Neuromancer*.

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

In either program, nothing shows until you pick a scene.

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

## Develop

Every scene is drawn by pure functions of the window's size and the time, in
`claude-code/hooks/lib/`. Each returns cells, and knows nothing of the program
that shows them: `weather.ts` (snow and its rain), `street.ts` (neon rain and
static), `neon.ts` (the bar sign), `lights.ts` (the strand). The two adapters
only place those cells.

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

## License

MIT. See `LICENSE`.
