# clint

[![tests (Linux, macOS)](https://github.com/breno/clint/actions/workflows/tests.yml/badge.svg)](https://github.com/breno/clint/actions/workflows/tests.yml)
[![agents (Linux, macOS)](https://github.com/breno/clint/actions/workflows/agents.yml/badge.svg?event=push)](https://github.com/breno/clint/actions/workflows/agents.yml)

Scenes for your coding agent's terminal. A scene is an animated backdrop that
falls in the cells the interface leaves blank, a strip above the prompt, and its
own words on the spinner. One scene shows at a time, and nothing shows until you
pick one.

![The xmas scene: a little snow, and a strand of colored lights above the prompt](docs/xmas.svg)

It draws in Claude Code, OpenCode, Antigravity CLI, Cursor/Grok Build and
Codex, and around any other terminal program:
[How it works](#how-it-works) says how much in each.

It is decoration only. It sends nothing over the network, and all it keeps is
the scene you picked: see [Security](#security).

**Quick install:**

```
curl -fsSL https://raw.githubusercontent.com/breno/clint/main/install.sh | sh
```

On macOS or Linux, with git and Node 22.18 or later. It runs
[`install.sh`](install.sh), which is short, and worth reading first:
[Install](#install) says what it does. Then start your agent again: a session
that is already open does not have clint.

## Quick start

The first time, on a terminal, the quick install shows the scenes for you to
keep one. To look through them again:

```
clint pick
```

![clint pick: a box names the scene and the fall, and the matrix scene falls around it](docs/pick.svg)

Left and right go through the scenes, and up and down make the fall heavier or
lighter. Enter keeps the one showing, and any other key leaves things as they
were. It is part of the `clint` command, which the quick install sets up.
Claude Code and OpenCode take what it keeps once, where they have kept no scene
of their own yet: after that, `/clint` picks there.

Claude Code and OpenCode need the least setup:

- **Claude Code:** the quick install has added the plugin. In a new session,
  type `/clint xmas`: that is the scene in the first picture. The backdrop
  shows in the fullscreen layout only: `/tui fullscreen`. `/clint off` turns it
  off, and `/clint` lists the scenes.
- **OpenCode:** name clint's folder in its config first. It is one line, which
  [OpenCode](#opencode) shows. Then type `/clint` and pick from the list.

Antigravity CLI, Cursor/Grok Build and Codex take a step or two more:
[Set up your program](#set-up-your-program) has each. And `clint wrap` draws
the backdrop around any other terminal program: `clint scene xmas`, then
`clint wrap vim`.

To watch one scene the same way, alone in the terminal, with no agent and
nothing set up:

```
clint play chatsubo
```

It shows the backdrop, the strip above a prompt, and the scene's words in turn.
Any key ends it, and it never changes which scene is showing.

## How it works

![The chatsubo scene in a storm: neon rain, and a bar sign above the prompt](docs/chatsubo-storm.svg)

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
| `matrix` | Green glyphs that rain down behind bright heads, and fade | Nothing | "Tracing the signal", "Deciphered" |

The pictures on this page are not screenshots:
[`docs/preview.ts`](docs/preview.ts) draws them from the code that draws the
scenes, at a `heavy` fall or, where the label says so, in a storm.

How much of a scene shows depends on the program. Where a plugin cannot draw the
backdrop, `clint wrap` draws it from outside:

| In | Backdrop | Strip | Words | Switch with |
| --- | --- | --- | --- | --- |
| [Claude Code](#claude-code) | ✅ in the fullscreen layout | ✅ above the prompt | ✅ on the spinner | `/clint` |
| [OpenCode](#opencode) | ✅ | ✅ above the prompt, or at the window's foot | ❌ | `/clint` |
| [Antigravity CLI](#antigravity-cli) | ✅ with `clint wrap agy` | ✅ in the status line | ✅ in the status line | `!clint scene ...`, or `/clint` through the model |
| [Cursor/Grok Build](#cursorgrok-build) | ✅ with `clint wrap grok` | ✅ in the status line | ✅ in the status line | `!clint scene ...`, or `/clint` through the model |
| [Codex](#codex) | ✅ with `clint wrap codex` | ✅ in the footer | ✅ in the footer | `!clint scene ...` |
| [Any other terminal program](#any-other-program) | ✅ with `clint wrap <command>` | ❌ | ❌ | `clint scene ...` in another terminal |

## Install

The quick install runs [`install.sh`](install.sh), which is short, and worth
reading first. It:

1. clones this repository into `~/.local/share/clint`, or updates it where it
   is there already;
2. fetches the packages `clint wrap` draws with, as their lockfile pins them;
3. links the `clint` command into `~/.local/bin`;
4. the first time, on a terminal, shows the scenes for you to pick one, as
   `clint pick` does: Enter keeps the one showing, and any other key, or 30
   seconds with no key, skips it;
5. adds the plugin to Claude Code, where that is installed;
6. prints the step left for each other program it finds: the steps under
   [Set up your program](#set-up-your-program).

It needs no password and no sudo, and edits no settings file itself. Run it
again to update. Where `~/.local/bin` is not on your `PATH`, it says so: add
it, or type `~/.local/bin/clint` for `clint`.

To install without step 4, set `CLINT_NO_PICKER` for the script. `CI=1` does
the same:

```
curl -fsSL https://raw.githubusercontent.com/breno/clint/main/install.sh | CLINT_NO_PICKER=1 sh
```

### With your coding agent

Say: "Install clint from https://github.com/breno/clint". The agent runs the
quick install, then does the step it printed for your program, which
[Set up your program](#set-up-your-program) shows in full. Where you already
have a status line, it should ask you first.

### By hand

These are the installer's first three steps, for the `clint` command. It needs
Node 22.18 or later, on macOS or Linux:

```
git clone https://github.com/breno/clint
cd clint/cli
npm ci --ignore-scripts
mkdir -p ~/.local/bin
ln -s "$PWD/bin/clint" ~/.local/bin/clint
```

- The last two lines put `clint` on your `PATH`, where `~/.local/bin` is on it.
  Any other folder on your `PATH` does as well.
- Where a section below says `~/.local/share/clint`, name your clone.

## Set up your program

![The inferno scene in a storm: embers rising over a bed of coals](docs/inferno-storm.svg)

Each section starts from the quick install, and has the same four steps.
[What was checked](#what-was-checked) gives the oldest version of each program
that works.

### Claude Code

1. **Install.** The quick install adds the plugin. So does this alone, from a
   shell:

   ```
   claude plugin install clint --marketplace breno/clint
   ```

2. **Start it again.** A new session loads the plugin.
3. **Pick a scene:** `/clint xmas`. The backdrop shows in the fullscreen layout
   only (`/tui fullscreen`), and the strip and the words in either layout.
4. **Turn it off:** `/clint off`

- `/plugin install clint --marketplace breno/clint` at the prompt does the
  same. Either adds the repository as a marketplace named `clint` and installs
  the plugin for you, in every project. The plugin needs Claude Code 2.1.331
  or later.
- A scene has colors for a light theme, and takes them when you pick one in
  `/theme`. With the "Auto" theme, or one of your own, Claude Code does not tell
  a plugin whether it is light. If the scene is then hard to see, start it as
  `CLINT_THEME=light claude`.

### OpenCode

1. **Install.** After the quick install, name clint's folder in OpenCode's
   config, by its full path. The installer prints it:
   `/Users/you/.local/share/clint/adapters/opencode`, or `/home/you/...` on
   Linux. `opencode --version` says which OpenCode you have.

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

2. **Start it again.** OpenCode loads the plugin as it starts.
3. **Pick a scene:** `/clint`, which opens a list to pick from
4. **Turn it off:** `/clint` again, and `off` in that list

- OpenCode 2 also takes `/clint` typed out, as in `/clint chatsubo`. OpenCode 1
  has the list only, and shows each scene as you move through it.
- The backdrop falls on the open background, and keeps off the sidebar, the
  prompt and any dialog.
- The strip sits above the prompt in OpenCode 2, and along the foot of the
  window in OpenCode 1.
- OpenCode draws the scene itself. One costs it 1 to 4% of one processor core,
  measured with OpenCode 1 on an Apple M1.

### Antigravity CLI

`clint wrap agy` draws the backdrop, and agy's status line shows the strip and
the words. Either works without the other.

1. **Install.** After the quick install, name the status line command in
   `~/.gemini/antigravity-cli/settings.json`:

   ```json
   {
     "statusLine": {
       "type": "command",
       "command": "node ~/.local/share/clint/adapters/agy/statusline.ts",
       "stack_with_default": true
     }
   }
   ```

2. **Start it again**, through clint: `clint wrap agy`
3. **Pick a scene**, at agy's prompt: `!clint scene xmas`, or
   `!clint scene next` for the one after. The `!` runs the line in your shell,
   with no model.
4. **Turn it off:** `!clint scene off`

- For `/clint` as a slash command, add the plugin:
  `agy plugin install https://github.com/breno/clint`. It spends tokens: in
  agy a plugin's command is a skill that the model runs, so each use takes a
  turn.
- The strip of an idle agy stands still: agy draws its status line only while
  something happens in it.
- More in [`adapters/agy/README.md`](adapters/agy/README.md): how to keep a
  status line command you already have, and how to set it up from the plugin
  alone, which agy keeps in `~/.gemini/config/plugins/clint`.

### Cursor/Grok Build

For the `grok` command. `clint wrap grok` draws the backdrop, and Grok's status
line shows the strip and the words. Either works without the other.

1. **Install.** After the quick install, name the status line command in
   `~/.grok/config.toml`:

   ```toml
   [ui.status_line]
   type = "command"
   command = "node ~/.local/share/clint/adapters/grok/statusline.ts"
   refresh_interval = 1
   ```

2. **Start it again**, through clint: `clint wrap grok`
3. **Pick a scene**, at Grok's prompt: `!clint scene xmas`, or
   `!clint scene next` for the one after. The `!` runs the line in your shell,
   with no model.
4. **Turn it off:** `!clint scene off`

- For `/clint` as a slash command, add the plugin:
  `grok plugin install https://github.com/breno/clint --trust`. It spends
  tokens: in Grok it is a skill that the model runs, so each use takes a turn.
- The strip shows once a session is open: Grok's welcome screen has no status
  line.
- More in [`adapters/grok/README.md`](adapters/grok/README.md): how to keep a
  status line command you already have, and how to set it up from the plugin
  alone, which Grok keeps in `~/.grok/installed-plugins/clint-d9b738cf/`.

### Codex

`clint wrap codex` draws the backdrop, and Codex's footer shows the strip and
the words. Either works without the other.

1. **Install.** The quick install is enough for the backdrop. For the footer,
   in Codex 0.178.0 or later (December 2026), add clint's server:

   ```
   codex mcp add clint -- node ~/.local/share/clint/adapters/codex/footer.ts
   ```

2. **Start it again**, through clint: `clint wrap codex`. For the footer, type
   `/statusline` there, choose "Choose a status line provider", and pick
   `clint`.
3. **Pick a scene**, at Codex's prompt: `!clint scene xmas`, or
   `!clint scene next` for the one after. The `!` runs the line in your shell,
   with no model.
4. **Turn it off:** `!clint scene off`

- The footer takes the place of the line where Codex shows the model and the
  folder. "Default status line", in the same list, brings that back.
- `alias codex='clint wrap codex'` in your shell's profile starts it through
  clint every time.
- More in [`adapters/codex/README.md`](adapters/codex/README.md).

### Any other program

`clint wrap` draws the backdrop around any terminal program. There is no strip
and there are no words.

1. **Install.** The quick install is all it needs.
2. **Start it**, through clint: `clint wrap vim`
3. **Pick a scene**, before you start or in another terminal:
   `clint scene xmas`, or `clint pick` to look through them
4. **Turn it off:** `clint scene off`

## Use

Switching needs no restart. In Claude Code and OpenCode:

```
/clint              what is showing, and the scenes
/clint xmas         a scene by its name, or auto, or off
/clint words off    your agent's own words; on brings the scene's back
```

Everywhere else, from any terminal, or after a `!` at the program's prompt:

```
clint scene         what is showing, and the scenes
clint scene xmas    a scene by its name, or auto, or off
clint words off     no word by the strip; on brings it back
```

- `auto` goes by the date and the hour on your computer's clock: `xmas` from 1
  December to 6 January, else `chatsubo` from 20:00 to 6:00, else `winter`. It
  changes by itself when the time comes. While `auto` is picked, `clint scene`,
  or `/clint` in Claude Code, says the rules and which scene they come to.
- `next` goes to the scene after the one showing, and from the last to the
  first: `/clint next`, or `clint scene next`. At a wrapped program's prompt,
  `!clint scene next` steps through them.
- The backdrop can fall thinner or thicker: add `light`, `heavy` or `storm`
  after the scene's name, as in `/clint xmas heavy`. `normal` puts it back. A
  storm is several times as thick as `heavy`, and faster:

  ![The winter scene in a storm: the window full of driving snow](docs/winter-storm.svg)

- In Claude Code and OpenCode the backdrop follows the work: while a turn runs
  it falls a good half thicker than you picked, and it calms when
  the agent is done. Under `clint wrap` the fall stays as you picked it.
- `words off` keeps the scene and leaves your agent its own words, as in
  "Thinking"; `words on` brings the scene's back. It stays as you set it when
  the scene changes or goes off. In a status line or a footer it takes the
  scene's word out, and the strip has the line to itself. OpenCode does not
  take it: it has no words to change.
- The scene, how thick it falls and the words setting are kept for the next
  session. Claude Code and OpenCode each keep their own. Every other program
  shares one, in `~/.config/clint/state.json` (under `$XDG_CONFIG_HOME` where
  that is set), which `clint pick` and `clint scene` set. Claude Code and
  OpenCode start with that scene too, until they have kept one of their own.
- A scene rests while the window is in the background. Under `clint wrap` it
  can only where the program has the terminal report the window's focus, as
  Codex does.
- Reduced motion is a setting that asks for less movement on screen. Only
  Claude Code tells a plugin of it: with it on, the backdrop is left out and the
  strip holds still. It is in `/config` there, and where it is unset, the
  setting on your computer counts. Everywhere else, switching the scene `off`
  is the way to stop it.

### Under `clint wrap`

- The first time, where no scene was ever picked, it shows the scenes before it
  starts your program, as `clint pick` does. Enter keeps the one showing. Any
  other key, or 30 seconds with no key, starts the program with no scene, and
  it says how to pick one later. It asks once. With `CLINT_NO_PICKER=1` or
  `CI=1` it does not ask.
- A program running under it shows a change of scene within about a second.
- A scene costs 1 to 3% of one processor core and 100 to 200 MB of memory on an
  Apple M1, and a little less on an M5 Pro. A storm costs more, the more so the
  larger the window: 7 to 9% on the M1 at 200 columns by 60 rows.

The scene can also take the whole screen while nobody is at work, like a
screensaver. This is experimental: it is checked on emulated terminals and was
seen in Linux ones, not yet on macOS.

```
clint idle 5
```

After five minutes with no key typed and no output from the program, the scene
fills the window, over whatever is there, a question the program is waiting on
included. A key brings the work back, and is not passed on to the program.
`clint idle off` stops it, which is how it starts.

[`adapters/codex/README.md`](adapters/codex/README.md) says more on this, and
on what the wrapper does and does not do around any program.

## When a scene does not show

![The matrix scene on a light ground: green glyphs raining down the window](docs/matrix.svg)

```
clint doctor
```

It says which of the five programs it finds, whether each is new enough, what of
clint is set up there, and what your terminal answers. It only reads, and
writes "not checked" where it cannot tell for sure. Paste it into a report:
paths in your home folder are shown as `~`.

In Claude Code, a backdrop or a strip can stop while its scene is on: the
program drops a drawing when one draw of it runs past a second, as when the
computer stalls. Turning the scene off and on brings it back: `/clint off`, then
`/clint xmas`.

## Remove

- Claude Code: `claude plugin uninstall clint`, then
  `claude plugin marketplace remove clint`.
- OpenCode: take the line out of `cli.json` or `tui.json`.
- Antigravity CLI: take `statusLine` out of
  `~/.gemini/antigravity-cli/settings.json`, or type `/statusline delete` at
  its prompt. Then `agy plugin uninstall clint` if you added the plugin.
- Cursor/Grok Build: take the `[ui.status_line]` section out of
  `~/.grok/config.toml`, then `grok plugin uninstall clint` if you added the
  plugin.
- Codex: pick "Default status line" in `/statusline`, then
  `codex mcp remove clint`.
- The `clint` command: delete the link in `~/.local/bin`, the clone
  (`~/.local/share/clint` where the installer made it), `~/.config/clint` and
  `~/.cache/clint`, and take the `codex` alias out of your shell's profile if
  you added it.

## Security

**Only the wrapper passes along what you type.** `clint wrap` runs your program
inside clint, so everything you type and everything the program prints passes
through it. That is so for the backdrop in Codex, Antigravity CLI and
Cursor/Grok Build, and for any other program you wrap. Use the wrapper at your
own risk: the license gives no warranty.

The first time, where no scene was ever picked, `clint wrap` shows the scenes
before it starts your program. The keys you press there are clint's own, and
none of them reaches the program. What you typed before the scenes showed
still does.

Everything else stays out of that path:

- **Claude Code** draws the scene itself. The plugin hands it what to draw,
  and never sees what you type. Of your settings it looks only for the theme's
  name. Of your files it reads one, clint's own `~/.config/clint/state.json`,
  as a session starts, until it has kept a scene of its own.
- **OpenCode** draws it too. There the plugin reads each finished screen to
  find the blank cells, so what is on the screen passes before it, your typing
  included. It keeps none of it. It reads the same one file, in the same way.
- **The status lines** in Antigravity CLI and Cursor/Grok Build are a small
  command that the program runs, and whose output it shows. It never sees
  what you type either.
- **The footer** in Codex is a small server that Codex runs on your machine.
  Codex tells it about the session each time: the folder, the model, the
  usage, and the session's name, which can be the first prompt you typed. It
  uses only the session's id and whether a turn is running, and keeps nothing.

So that nothing passing through the wrapper has anywhere to go, clint is kept
small and closed:

- **No network.** Nothing clint runs opens a connection.
  [`cli/offline.test.ts`](cli/offline.test.ts) reads every source file, and
  fails on a module, a call or a tool that could, and on a new file that
  starts a program. Only the installer fetches: this repository, and the
  packages below.
- **Few packages, pinned.** Only `clint wrap` has any: a pseudo-terminal, and
  a terminal emulator with its Unicode add-on, pinned to exact versions by a
  lockfile. The pseudo-terminal comes already built: npm's signature shows it
  is the file that was published, but nothing signed shows that it was built
  from the source its author gives.
- **Little reach.** The `clint` command writes one file,
  `~/.config/clint/state.json`, and a log only where `CLINT_DEBUG` names one.
  In Claude Code and OpenCode the program keeps the scene itself, and the
  plugin only reads that file, for the scene to start with. Node keeps
  its compiled copies of clint's own files in `~/.cache/clint`, which clint
  uses only if the folder is yours and nobody else can write to it. clint
  starts the program you wrap, a status line command you ask it to keep, and
  `stty`. `clint doctor` starts each agent it finds, to ask for its version.
- **Checked on every push.** The tests run with read-only access and no
  secrets, on actions pinned to a commit. clint's packages are installed as
  locked, with their install scripts off, and checked against npm's signatures
  and known advisories. Dependabot proposes updates.

To report a problem, open an issue; for one that should stay private, write to
breno@breno.org.

## What was checked

![The swamp scene: will-o'-the-wisps over reeds and rippling water](docs/swamp.svg)

These programs ship a new version every few days. "Needs" is the version in
which what clint draws on arrived, and the month it came out; for OpenCode 2,
it is the first that loads the plugin. "Checked on" is where clint was last
seen to work, in December 2026, and no promise for the version after. Expect a
break now and then: in September 2026, OpenCode 2 stopped every plugin written
for version 1. If a newer version breaks a scene, open an issue with what
`clint doctor` prints.

| Program | Needs | Checked on |
| --- | --- | --- |
| Claude Code | 2.1.331 or later (November 2026) | 2.1.358 |
| OpenCode | 1.14.42 or later (May 2026); of version 2, 2.0.23 or later (October 2026) | 1.19.6 and 2.6.7 |
| Antigravity CLI | 1.3.3 or later (October 2026) | 1.6.4 |
| Cursor/Grok Build | 1.0.7 or later (August 2026); the words need 1.0.52 (October 2026) | `grok` 2.0.25 |
| Codex | Any for `clint wrap codex`; the footer needs 0.178.0 (December 2026) | 0.180.0 |

`clint wrap` itself needs no version: it uses nothing of the program it runs,
only what that program writes to the terminal.

Known problems in terminals: inside tmux, making the window smaller after
`clint scene off` can put blank rows between lines; rxvt-unicode 9 lacks some
of the strips' characters; and in WezTerm the idle scene never covers a shell.

<details>
<summary>Checked: the tests, the programs themselves, their newest versions, by hand, and in terminals</summary>

- **The tests**, on every push to `main` and every pull request: on Linux
  (Ubuntu) under Node 22 and 24, and on macOS under Node 24.
- **The programs themselves**, on every push to `main`: a second workflow runs
  them on Linux (Ubuntu) and macOS, in the versions above, not signed in, on an
  emulated terminal. At the first screen of Codex, Claude Code, Antigravity CLI
  and Cursor/Grok Build, `clint wrap` with no scene matches the program alone,
  cell for cell. With a scene, only blank cells change, none within two cells
  of text. Each check says `clint scene off` first: where no scene was ever
  picked, the first `clint wrap` shows the scenes before the program. In
  OpenCode 1 and 2, the plugin draws the scene on the first screen once it is
  picked, and nothing before that or with it off.
- **Their newest versions**, once a week, in the same workflow. An issue opens
  by itself when it fails. It sees only what shows without signing in, and the
  fix is still made by hand. The workflow can also be started on the oldest
  versions in the table, for nearly the same checks.
- **By hand**, on macOS: each program above (OpenCode 1 at 1.19.4 and Codex at
  0.166.0), the last three without signing in; the installer, in a home folder
  of its own; and the footer in Codex 0.180.0, for every scene and with none.
- **In terminals**, from screenshots: `clint play`, and `clint wrap` around a
  shell and around full-screen programs.
  - On macOS 26: Terminal 2. Ghostty 1 is where clint is written and used.
  - On Linux, on a virtual display: xterm 390, GNOME Terminal 3, Konsole 23,
    kitty 0.32, Alacritty 0.13, WezTerm 20240203, Ghostty 1, foot 1, tmux 3,
    zellij 0.46, GNU screen 4, and over `ssh`.

</details>

Not checked:

- The picker, the status lines and Codex's footer by eye on a real terminal:
  they were checked on emulated ones.
- On macOS, terminals other than Terminal and Ghostty.
- By eye, what `clint wrap` does around a shell once a window has been dragged
  to a new size: that was changed after the terminals above were seen, and
  checked on an emulated one.
- In a real session of Claude Code or OpenCode: the scene they take from the
  `clint` command, the hint they show once, and the list in OpenCode 1 that
  shows each scene as you move. Only their tests ran.
- A signed-in Codex, Antigravity CLI or Cursor/Grok Build session: so no slash
  command there has been run through a model, nor `!` at Antigravity CLI's
  prompt.
- On Linux: a scene in a Claude Code session, where only the plugin's tests
  ran; Codex's footer; and OpenCode and Cursor/Grok Build past their first
  screens.
- Windows: the wrapper does not support it, and nothing else was checked
  there.

[`adapters/codex/README.md`](adapters/codex/README.md),
[`adapters/agy/README.md`](adapters/agy/README.md) and
[`adapters/grok/README.md`](adapters/grok/README.md) say more on both lists.

## Add a scene

![The winter scene: snow falling, and nothing above the prompt](docs/winter.svg)

A scene is one folder: its words for the spinner, and functions that say which
cells to draw at a moment. [`CONTRIBUTING.md`](CONTRIBUTING.md) gives the
steps. It is written for a coding agent, so in a clone "add a scene called
harbor" is a fair thing to ask yours. `clint play` shows it while it is being
written.

Everything runs under plain Node 22.18 or later, with no build step.
[`CONTRIBUTING.md`](CONTRIBUTING.md) also says where each part is, how to
check a change, and the rules a change is held to. How the wrapper is laid out
is in [`adapters/codex/README.md`](adapters/codex/README.md).

## Credits

To the OGs: [Xsnow](https://www.ratrabbit.nl/ratrabbit/xsnow/),
[XScreenSaver](https://www.jwz.org/xscreensaver/) and
[CMatrix](https://github.com/abishekvashok/cmatrix). And to all their
descendants, spawn and mutations, this one included.

## License

MIT. See [`LICENSE`](LICENSE).
