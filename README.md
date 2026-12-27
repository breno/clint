# clint

[![tests (Linux, macOS)](https://github.com/breno/clint/actions/workflows/tests.yml/badge.svg)](https://github.com/breno/clint/actions/workflows/tests.yml)
[![agents (Linux, macOS)](https://github.com/breno/clint/actions/workflows/agents.yml/badge.svg?event=push)](https://github.com/breno/clint/actions/workflows/agents.yml)

Scenes for your coding agent's terminal. A scene is an animated backdrop that
falls in the cells the interface leaves blank, a strip above the prompt, and its
own words on the spinner. One scene shows at a time, and nothing shows until you
pick one.

It is decoration only. It sends nothing over the network, and all it keeps is
the scene you picked: see [Security](#security).

**Quick install:**

```
curl -fsSL https://raw.githubusercontent.com/breno/clint/main/install.sh | sh
```

On macOS or Linux, with git and Node 22.18 or later. Then start your agent
again: a session that is already open does not have clint. The steps for each
agent are [below](#install).

![The xmas scene: snow falling, and a strand of lights above the prompt](docs/xmas.svg)

## How it works

Pick a scene:

```
/xmas, or any scene's name      in Claude Code and OpenCode; the same again turns it off
clint scene xmas                for every other program, which you start through clint:
clint wrap codex                  Codex
clint wrap agy                    Antigravity CLI, `grok`, or any other program
clint scene off                 stops it
```

More under [Use](#use).

Everything is drawn on your machine: through each program's own plugin surface
where it has one, and around the program with `clint wrap` where it has none.
No model is asked anything, so a scene costs no tokens. The one exception is in
Antigravity CLI and Cursor/Grok Build, where a slash command goes through the
model: `/clint` there takes a turn and spends tokens, and `!clint scene ...`
does neither.

These scenes come with it, and they are meant to be added to. Ask your agent
for one of your own: [`CONTRIBUTING.md`](CONTRIBUTING.md) tells it how.
Contributions are welcome.

| Scene | Backdrop | Above the prompt | Words |
| --- | --- | --- | --- |
| `xmas` | Steady snow | A strand of twinkling lights | "Jingling", "Sleighed" |
| `winter` | Snow that turns to rain in spells, and back | Nothing | "Brewing cocoa", "Snowed in" |
| `chatsubo` | Neon rain, with a band of static rolling down now and then | A flickering bar sign and its reflection | "Jacking in", "Flatlined" |
| `inferno` | Embers that rise, cool and go out | A bed of coals with slow heat in it | "Abandoning all hope", "Rebeheld the stars", after Dante |
| `swamp` | Will-o'-the-wisps low over the water, and fireflies | Cattails and lily pads in rippling water, and now and then a pair of eyes | "Wading in", "Bogged down" |

How much of a scene shows depends on the program. Where a plugin cannot draw the
backdrop, `clint wrap` draws it from outside:

| In | Backdrop | Strip | Words | Switch with |
| --- | --- | --- | --- | --- |
| Claude Code | ✅ in the fullscreen layout | ✅ above the prompt | ✅ on the spinner | `/clint` |
| OpenCode | ✅ | ✅ above the prompt, or at the window's foot | ❌ | `/clint` |
| Antigravity CLI | ✅ with `clint wrap agy` | ✅ in the status line | ✅ in the status line | `!clint scene ...`, or `/clint` through the model |
| Cursor/Grok Build | ✅ with `clint wrap grok` | ✅ in the status line | ✅ in the status line | `!clint scene ...`, or `/clint` through the model |
| Codex | ✅ with `clint wrap codex` | ✅ in the footer | ✅ in the footer | `!clint scene ...` |
| Any other terminal program | ✅ with `clint wrap <command>` | ❌ | ❌ | `clint scene ...` in another terminal |

## Install

The quick way, on macOS or Linux with git and Node 22.18 or later:

```
curl -fsSL https://raw.githubusercontent.com/breno/clint/main/install.sh | sh
```

[`install.sh`](install.sh) is short, and worth reading first. It:

1. clones this repository into `~/.local/share/clint`, or updates it where it
   is there already;
2. fetches the packages `clint wrap` draws with, as their lockfile pins them;
3. links the `clint` command into `~/.local/bin`;
4. adds the plugin to Claude Code, where that is installed;
5. prints the step left for each other program it finds: the steps below.

It needs no password and no sudo, and edits no settings file itself. Run it
again to update. To install by hand, or for one program only, follow that
program's section below.

**Then start your agent again.** A session that is already open does not have
clint: a plugin and a status line are loaded when their program starts, and a
wrapped program has to be started through `clint`. After that, switching
scenes needs no restart.

### With your coding agent

Say: "Install clint from https://github.com/breno/clint". The agent runs the
line above, then does the step it printed for your program, which that
program's section below shows in full. Where you already have a status line,
it should ask you first.

### Claude Code

From a shell:

```
claude plugin install clint --marketplace breno/clint
```

Or at the prompt of a terminal session:

```
/plugin install clint --marketplace breno/clint
```

This adds the repository as a marketplace named `clint` and installs the plugin
for you, in every project. Start a new session to load it. The backdrop needs
Claude Code 2.1.331 or later.

### OpenCode

Clone this repository anywhere, then name its `adapters/opencode` folder in
OpenCode's config, by its full path. The installer's clone is
`~/.local/share/clint`, so the folder is then
`/Users/you/.local/share/clint/adapters/opencode`, or `/home/you/...` on Linux.

OpenCode 2, in `~/.config/opencode/cli.json`:

```json
{
  "plugins": ["/full/path/to/clint/adapters/opencode"]
}
```

OpenCode 1, in `~/.config/opencode/tui.json`:

```json
{
  "$schema": "https://opencode.ai/tui.json",
  "plugin": ["/full/path/to/clint/adapters/opencode"]
}
```

Start OpenCode again.

### The `clint` command

Codex, Antigravity CLI and Cursor/Grok Build switch scenes with it, and it draws
the backdrop around any terminal program. It needs Node 22.18 or later, on macOS
or Linux. A scene under `clint wrap` costs 1 to 3% of one processor core and 100
to 200 MB of memory on an Apple M1, and a little less on an M5 Pro.

```
git clone https://github.com/breno/clint
cd clint/cli
npm ci --ignore-scripts
mkdir -p ~/.local/bin
ln -s "$PWD/bin/clint" ~/.local/bin/clint
```

- These are the installer's steps, by hand.
- `npm ci --ignore-scripts` fetches the two libraries `clint wrap` draws with,
  as the lockfile pins them, into `cli/node_modules`. `clint scene` and
  `clint play` need neither.
- The last two lines put `clint` on your `PATH`, where `~/.local/bin` is on it.
  Any other folder on your `PATH` does as well.

To watch a scene alone in the terminal, with no agent and nothing set up:

```
clint play chatsubo heavy
```

It shows the backdrop, the strip above a prompt, and the scene's words in turn.
Any key ends it. With no scene named it plays the one that is showing, and it
never changes which one that is.

![The chatsubo scene: neon rain, and a bar sign above the prompt](docs/chatsubo.svg)

The scene can also take the whole screen while nobody is at work, like a
screensaver. This is experimental: it is checked on emulated terminals, and
not yet by eye on real ones.

```
clint idle 5
```

Under `clint wrap`, after five minutes with no key typed and no output from the
program, the scene fills the window, over whatever is there, a question the
program is waiting on included. A key brings the work back, and output from the
program does too. That key is not passed on to the program, and nor is anything
else typed until the keyboard has been still for a second. `clint idle off`
stops it, which is how it starts, and `clint idle` says what is set. The scene
moves for five minutes, then holds still. Where clint cannot be sure of giving
the screen back as it was, it leaves it alone; more on that in
[`adapters/codex/README.md`](adapters/codex/README.md).

When a scene does not show, start with:

```
clint doctor
```

It says which of the five programs it finds, whether each is new enough, what of
clint is set up there, and what your terminal answers. Paste it into a report:
paths in your home folder are shown as `~`. It only reads, writes "not checked"
where it cannot tell for sure, and exits with 0 whatever it finds.

### Codex

Codex gives a plugin no place for a backdrop, so it is painted around it from
outside. With the `clint` command installed:

```
clint scene chatsubo
clint wrap codex
```

`alias codex='clint wrap codex'` in your shell's profile does it every time.

For the strip and the words, Codex 0.178.0 or later (December 2026) can show a
footer that an MCP server gives it. Add clint's, by the path of your clone:

```
codex mcp add clint -- node ~/.local/share/clint/adapters/codex/footer.ts
```

Then start Codex again, type `/statusline`, choose "Choose a status line
provider", and pick `clint`. It takes the place of the line where Codex shows
the model and the folder; "Default status line", in the same list, brings that
back. More in [`adapters/codex/README.md`](adapters/codex/README.md).

### Antigravity CLI

It needs Node 22.18 or later.

```
agy plugin install https://github.com/breno/clint
```

Then name the status line command in `~/.gemini/antigravity-cli/settings.json`,
which a plugin cannot do for you:

```json
{
  "statusLine": {
    "type": "command",
    "command": "node ~/.gemini/config/plugins/clint/adapters/agy/statusline.ts",
    "stack_with_default": true
  }
}
```

After the installer, the command can name its clone instead: `node
~/.local/share/clint/adapters/agy/statusline.ts`. The plugin then adds only the
slash commands. Start agy again.

Those slash commands (`/clint`, and each scene's name) spend tokens.
In agy a plugin's command is a skill that the model runs, so each one takes a
turn. To switch for nothing, type `!clint scene chatsubo`: the `!` runs it in
your shell, with no model.

For the backdrop as well, install the `clint` command and start agy as `clint
wrap agy`. More in [`adapters/agy/README.md`](adapters/agy/README.md), including
how to keep a status line command you already have.

### Cursor/Grok Build

For the `grok` command. It needs Node 22.18 or later.

```
grok plugin install https://github.com/breno/clint --trust
```

Then name the status line command in `~/.grok/config.toml`, which a plugin
cannot do for you, and start Grok again:

```toml
[ui.status_line]
type = "command"
command = "node ~/.grok/installed-plugins/clint-d9b738cf/adapters/grok/statusline.ts"
refresh_interval = 1
```

`clint-d9b738cf` is the folder Grok makes for a plugin installed from that
address. Installed from any other, it has another name, which `grok plugin
details clint` prints as `path:`.

After the installer, the command can name its clone instead: `node
~/.local/share/clint/adapters/grok/statusline.ts`. The plugin then adds only the
slash commands.

Those slash commands spend tokens here too: in Grok they are skills that the
model runs. `!clint scene chatsubo` switches with no model.

For the backdrop as well, install the `clint` command and start Grok as `clint
wrap grok`. More in [`adapters/grok/README.md`](adapters/grok/README.md),
including how to keep a status line command you already have.

## Use

![The inferno scene: embers rising over a bed of coals](docs/inferno.svg)

```
/clint                                   what is showing, and the scenes
/clint scene <name|auto|off> [light|normal|heavy]
/clint words <on|off>                    the scene's words, or your agent's own
/xmas, or any scene's name               a shortcut: that scene on or off
```

- `auto` goes by the date and the hour on your computer's clock: `xmas` from 1
  December to 6 January, else `chatsubo` from 20:00 to 6:00, else `winter`. It
  changes by itself when the time comes. `clint scene`, or `/clint` in Claude
  Code, says the rules and which scene they come to.
- `light`, `normal` and `heavy` set how thick the backdrop falls. It starts at
  `normal`.
- In Claude Code and OpenCode the backdrop follows the work: while a turn runs
  it falls a good half thicker than you picked, `heavy` too, and it calms when
  the agent is done. `clint wrap` cannot see a turn, so under it the fall stays
  as you picked it.
- `words off` keeps the scene and leaves your agent its own words, as in
  "Thinking"; `words on` brings the scene's back. It stays as you set it when the
  scene changes or goes off. OpenCode does not take it: it has no words to change.
- The scene, how thick it falls and the words setting are kept for the next
  session.
- A scene rests while the window is in the background.
- Reduced motion is a setting that asks for less movement on screen. Only
  Claude Code tells a plugin of it: with it on, the backdrop is left out and the
  strip holds still. Everywhere else, switching the scene `off` is the way to
  stop it.

In Claude Code:

- The backdrop shows in the fullscreen layout only (`/tui fullscreen`). The
  strip and the words show in either layout.
- During a long turn the spinner moves on to the scene's next word every 30
  seconds.
- Reduce motion is in `/config`. Where it is unset there, the setting on your
  computer counts.
- A scene has colors for a light theme, and takes them when you pick one in
  `/theme`. With the "Auto" theme, or one of your own, Claude Code does not tell
  a plugin whether it is light. If the scene is then hard to see, start it as
  `CLINT_THEME=light claude`.

In OpenCode:

- `/clint` opens a list to pick from. OpenCode 2 also takes it typed out, as in
  `/clint scene chatsubo heavy`; OpenCode 1 has the list only.
- The backdrop falls on the open background, and keeps off the sidebar, the
  prompt and any dialog.
- The strip sits above the prompt in OpenCode 2, and along the foot of the
  window in OpenCode 1.
- There are no words: OpenCode has no spinner word to change.
- OpenCode draws the scene itself. One costs it 1 to 4% of one processor core,
  measured with OpenCode 1 on an Apple M1.

In Codex, Antigravity CLI and Cursor/Grok Build:

- `clint scene <name|auto|off> [light|normal|heavy]` switches, from any terminal.
  Inside any of them, start the line with `!` to run it where you are:
  `!clint scene winter heavy`.
- `clint words off` takes the scene's word out of the status line or footer, and
  the strip has the line to itself. The program's own words stay as they are.
- A program running under `clint wrap` shows the change within about a second.
- A status line shows it when its program next draws the line. Antigravity
  CLI does that only while something happens in it, so the strip of an idle
  one stands still. Codex draws its footer about once a second.
- Under `clint wrap`, a scene can rest in the background only where the program
  has the terminal report the window's focus, as Codex does.
- If `clint wrap` itself is killed with `kill -9`, it cannot put the terminal
  back as it was, and what you type may not show: type `reset` and press Enter.
- In Antigravity CLI and Cursor/Grok Build, `/clint` and each scene's name, as
  `/xmas`, work too, but they go through the model: each takes a turn and spends
  tokens. `!clint scene ...` does neither.
- These three share one kept scene, in `~/.config/clint/state.json` (under
  `$XDG_CONFIG_HOME` where that is set). Claude Code and OpenCode each keep
  their own.

## Remove

- Claude Code: `claude plugin uninstall clint`, then
  `claude plugin marketplace remove clint`.
- OpenCode: take the line out of `cli.json` or `tui.json`.
- Antigravity CLI: `/statusline delete` in agy, then
  `agy plugin uninstall clint`.
- Cursor/Grok Build: take the `[ui.status_line]` section out of
  `~/.grok/config.toml`, then `grok plugin uninstall clint`.
- Codex: pick "Default status line" in `/statusline`, then
  `codex mcp remove clint`.
- The `clint` command: delete the link in `~/.local/bin`, the clone
  (`~/.local/share/clint` where the installer made it), `~/.config/clint` and
  `~/.cache/clint`, and take the `codex` alias out of your shell's profile if
  you added it.

## Security

**Only the wrapper passes along what you type.** `clint wrap` runs your agent
inside clint, so everything you type and everything the agent prints passes
through it. That is so for Codex, for the backdrop in Antigravity CLI and Cursor/Grok
Build, and for any other program you wrap. Use the wrapper at your own risk:
the license gives no warranty.

Everything else stays out of that path:

- **Claude Code** draws the scene itself. The plugin hands it what to draw,
  and never sees what you type. Of your settings it looks only for the theme's name.
- **OpenCode** draws it too. There the plugin reads each finished screen to
  find the blank cells, so what is on the screen passes before it, your typing
  included. It keeps none of it.
- **The status lines** in Antigravity CLI and Cursor/Grok Build are a small
  command that the program runs, and whose one line it shows. It never sees
  what you type either.
- **The footer** in Codex is a small server that Codex runs on your machine and
  asks for the footer. Codex tells it about the session each time: the folder,
  the model, the usage, and the session's name, which can be the first prompt
  you typed. It uses only the session's id and whether a turn is running, and
  keeps nothing.

So that nothing passing through the wrapper has anywhere to go, clint is kept
small and closed:

- **No network.** Nothing clint runs opens a connection. A test reads every
  source file and fails on a module, a call or a tool that could, and on a new
  file that starts a program. Only the installer fetches: this repository, and
  the packages below.
- **Few packages, pinned.** Only `clint wrap` has any: a pseudo-terminal and a
  terminal emulator, pinned to exact versions by a lockfile. Nothing else
  needs a package. The pseudo-terminal comes already built: npm's signature
  shows it is the file that was published, but nothing signed shows that it was
  built from the source its author gives.
- **Little reach.** The `clint` command writes one file,
  `~/.config/clint/state.json`, and a log only where `CLINT_DEBUG` names one.
  Node keeps its compiled copies of clint's own files in `~/.cache/clint`
  (under `$XDG_CACHE_HOME` where that is set), so that clint starts faster and
  takes less memory. clint uses that folder only if it is yours and nobody
  else can write to it, and you can delete it at any time.
  It starts the program you wrap, a status line command you ask it to keep,
  and `stty`. `clint doctor` starts each of the five agents it finds, to ask for
  its version. In Claude Code and OpenCode the scene is kept in the program's
  own settings.
- **Checked on every push.** The tests run with read-only access and no
  secrets, on actions pinned to a commit. clint's packages are installed as
  locked, with their install scripts off, and checked against npm's signatures
  and known advisories. Dependabot proposes updates.

To report a problem, open an issue; for one that should stay private, write to
breno@breno.org.

## What was checked

![The swamp scene: will-o'-the-wisps over rippling water](docs/swamp.svg)

These programs ship a new version every few days. "Checked on" is where clint
was last seen to work, in December 2026, and no promise for the version after.
If a newer one breaks a scene, open an issue with what `clint doctor` prints. A
weekly run on the newest versions opens one by itself when it fails, but only on
what it can see without signing in, and the fix is still made by hand. I expect
a real break now and then: in September 2026, OpenCode 2 stopped every plugin
written for version 1.

| Program | Needs | Checked on |
| --- | --- | --- |
| Claude Code | 2.1.331 or later (November 2026) | 2.1.358 |
| OpenCode | 1.14.42 or later (May 2026); of version 2, 2.0.23 or later (October 2026) | 1.19.6 and 2.6.7 |
| Antigravity CLI | 1.3.3 or later (October 2026) | 1.6.4 |
| Cursor/Grok Build | 1.0.7 or later (August 2026); the words need 1.0.52 (October 2026) | `grok` 2.0.25 |
| Codex | Any for `clint wrap codex`; the footer needs 0.178.0 (December 2026) | 0.180.0 |

"Needs" is the version in which what clint draws on arrived, and the month it
came out; for OpenCode 2, it is the first that loads the plugin. For Antigravity
CLI and Cursor/Grok Build, that version and the one before it were run by hand,
not signed in. The second workflow below can also be started on these oldest
versions, and makes nearly the same checks of them. `clint wrap` uses nothing of
the program it runs, only what that program writes to the terminal.

- Every push runs the tests on macOS and on Linux (Ubuntu), under Node 22 and
  24.
- By hand, on macOS: each program above (OpenCode 1 at 1.19.4 and Codex at
  0.166.0), the last three without signing in, and the installer, in a home
  folder of its own.
- By hand, on macOS: the footer in Codex 0.180.0, not signed in, on an emulated
  terminal, for every scene and with none. A command run with `!` and a turn
  answered by a stand-in for the model both brought the word up.
- On every push, on Linux (Ubuntu) and macOS, a second workflow runs the
  programs themselves, in the versions above, not signed in, on an emulated
  terminal. At the first screen of Codex, Claude Code, Antigravity CLI and
  Cursor/Grok Build, `clint wrap` with no scene matches the program alone, cell
  for cell. With a scene, only blank cells change, none within two cells of
  text. In OpenCode 1 and 2, the plugin draws the scene on the first screen
  once it is picked, and nothing before that or with it off.
- Once a week, the same workflow runs on the newest version of each program, so
  that a version that breaks clint shows.

Not checked: the wrapper, the status lines and Codex's footer by eye on a real
terminal, since they were checked on emulated ones; a signed-in Codex,
Antigravity or Grok session, so no slash command there has been run through a
model; Codex's footer on Linux; OpenCode and Cursor/Grok Build on Linux, past
their first screens. The wrapper does not support Windows, and nothing else was
checked there.
[`adapters/codex/README.md`](adapters/codex/README.md),
[`adapters/agy/README.md`](adapters/agy/README.md) and
[`adapters/grok/README.md`](adapters/grok/README.md) say more.

## Add a scene

Scenes are meant to be added. One is a folder: a name, a list of words for the
spinner, and a pure function that says which cells to draw at a moment.
[`CONTRIBUTING.md`](CONTRIBUTING.md) gives the steps. It is written for a coding
agent, so in a clone "add a scene called harbor" is a fair thing to ask yours.
`clint play` shows it while it is being written.

![The winter scene: snow that turns to rain in spells](docs/winter.svg)

## Develop

Each program's adapter is a folder under `adapters/`. The `clint` command and
the wrapper are in `cli/`.

Everything runs under plain Node, with no build step. Every scene is drawn by
pure functions of the window's size and the time. Each scene has a folder under
`adapters/claude-code/hooks/scenes/`: `chatsubo/street.ts` is the neon rain and
static, `chatsubo/neon.ts` the bar sign, `xmas/lights.ts` the strand. What
scenes share is in `adapters/claude-code/hooks/lib/`, as `weather.ts` is, the
snow and its rain. Each returns cells, and knows nothing of the program that
shows them. The adapters only place those cells. `node docs/preview.ts xmas >
docs/xmas.svg` redraws a scene's picture from them.

The Claude Code plugin is in `adapters/claude-code/`. `hooks/scenes.ts` lists
the scenes, and `hooks/register.tsx` shows the one that is on through two
surface modules: one draws any backdrop, the other any strip.

```
claude --plugin-dir ./adapters/claude-code     run a session with it loaded from disk
claude plugin validate ./adapters/claude-code
claude plugin test ./adapters/claude-code
```

The OpenCode adapter is in `adapters/opencode/`, and `tui.tsx` is its one entry
for OpenCode 1 and 2. What checking it needs is installed under
`adapters/opencode/dev/`, a folder of its own so that OpenCode never loads those
copies of its libraries in place of its own.

```
cd adapters/opencode/dev
npm ci --ignore-scripts
npm run check                            type-check against both OpenCode APIs
npm test
```

The `clint` command and its wrapper are in `cli/`.
[`adapters/codex/README.md`](adapters/codex/README.md) says how they are laid
out.

```
cd cli
npm ci --ignore-scripts
node --test
```

The Antigravity adapter is in `adapters/agy/`, and its manifest in
`.antigravity-plugin/` at the repository's root.
[`adapters/agy/README.md`](adapters/agy/README.md) says why.

```
node --test adapters/agy/*.test.ts                from the repository's root
```

The Cursor/Grok Build adapter is in `adapters/grok/`, and its manifest in
`.grok-plugin/`. It draws with the Antigravity adapter's `strip.ts`, and adds
what Grok does its own way.

```
node --test adapters/grok/*.test.ts               from the repository's root
```

Codex's footer is `adapters/codex/footer.ts`, and draws with that `strip.ts`
too.

```
node --test adapters/codex/*.test.ts              from the repository's root
```

## License

MIT. See `LICENSE`.
