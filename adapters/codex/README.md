# clint for Codex CLI

Scenes in `codex`, OpenAI's terminal coding agent. Codex gives a plugin no
place for a backdrop, so the scene is drawn from outside: `clint wrap codex`
runs Codex in a wrapper that paints the scene's backdrop into the cells Codex
leaves blank.

| Scene | Backdrop |
| --- | --- |
| `xmas` | Steady snow |
| `winter` | Snow that turns to rain in spells, and back |
| `chatsubo` | Neon rain, with a band of static rolling down now and then |

Only the backdrop shows. The strip above the prompt and the words on the
spinner are not drawn in Codex: see "What does not work".

## Install

It needs Node 22.18 or later on your `PATH`, on macOS or Linux.

```
git clone https://github.com/breno/clint
cd clint/cli
npm ci --ignore-scripts
mkdir -p ~/.local/bin
ln -s "$PWD/bin/clint" ~/.local/bin/clint
```

- `npm ci --ignore-scripts` fetches what the wrapper draws with, as the
  lockfile pins it: two libraries, kept in
  `cli/node_modules`. One is a pseudo-terminal, which comes built, and the
  other a terminal emulator with no screen. Nothing is compiled and nothing is
  installed outside that folder.
- Without them, `clint wrap codex` says what to install and runs Codex with no
  scene. `clint scene` works with nothing installed.
- The last two lines put `clint` on your `PATH`, where `~/.local/bin` is on it.
  Any other folder on your `PATH` does as well.

To remove it, delete that link, the clone and `~/.config/clint`, and take the
alias below out of your shell's profile if you added it.

## Use

```
clint scene chatsubo                     pick a scene
clint wrap codex                         run Codex with it falling around it
```

- Whatever follows `clint wrap codex` goes to Codex:
  `clint wrap codex resume --last`.
- To have it every time, add `alias codex='clint wrap codex'` to your shell's
  profile. With no scene picked, Codex under the wrapper looks as it does
  alone.
- Both of Codex's layouts work: the full screen it starts in, and the inline
  one (`codex --no-alt-screen`).
- `clint wrap <command>` does the same for any program: `clint wrap vim`.

```
clint scene                              what is showing, and how to switch
clint scene <xmas|winter|chatsubo|off> [light|normal|heavy]
```

To switch while Codex runs:

- In Codex, start the line with `!`, which runs a terminal command with no
  model in between: `!clint scene winter heavy`. On Codex 0.166.0 this ran, and
  the scene changed, under the default permissions and under
  `--sandbox read-only`.
- Or run `clint scene winter heavy` in another terminal.

Either way the wrapper sees it within about a second, with no restart. The
scene is kept in `~/.config/clint/state.json` (under `$XDG_CONFIG_HOME` where
that is set), which the wrapper and the Antigravity status line read. Claude
Code and OpenCode each keep their own.

`light`, `normal` and `heavy` set how thick it falls. It starts at `normal`.

### Colors

The wrapper asks the terminal for its background color as it starts, and
draws for a dark or a light one. Where the terminal does not say, it takes
`COLORFGBG`, and failing that a dark one. `CLINT_THEME=light` or
`CLINT_THEME=dark` settles it yourself.

It draws in 24-bit color where `COLORTERM` is `truecolor` or `24bit`, and in
the nearest of 256 colors anywhere else. With `NO_COLOR` set, the scene is
drawn faint, in the terminal's own color.

## What the wrapper does, and does not do

- What Codex writes reaches the terminal byte for byte, and what you type
  reaches Codex the same: keys, the mouse, a paste. The wrapper only adds.
- A drop lands only in a cell that is blank and plain, with nothing written
  beside it, and never under the cursor.
- Before anything that can move what is on the screen (a scroll, a clear, a
  line inserted, the other screen) the scene is taken away, so none of it is
  carried into the scrollback. It comes back once the screen has been still
  for a third of a second, or a second if it keeps moving.
- It never writes in the middle of one of Codex's sequences, nor inside a
  frame Codex has open. The cursor, the colors and a wrap owed at the right
  edge are left as Codex had them.
- It draws ten frames a second at most. On an Apple M1, a scene took 1 to 2%
  of one processor core in a window of 120 by 40, and up to 3% in one of 200 by
  60; with no scene it took next to none. The wrapper holds 100 to 200 MB of
  memory, and an hour of running did not make it grow. `node cli/dev/cost.ts`
  measures it on your machine.
- It rests while the window is in the background, which Codex has the terminal
  tell it. A program that does not ask the terminal for that gets no rest.
- It knows nothing of reduced motion. `clint scene off` stops it.
- It exits with Codex's exit code. Run with its output piped, or from inside
  another `clint wrap`, it just runs the command.

## What does not work

- **The strip and the words.** There is no strip of lights, no bar sign, no
  word on the spinner. The wrapper could keep rows for a strip only by
  rewriting where Codex draws, which it never does. Since 0.178.0 (December
  2026) Codex can show a custom footer from an MCP server, picked with
  `/statusline`; clint does not draw there yet.
- **A window that changes size.** The terminal moves what is on it before the
  wrapper hears, drops included, and the wrapper cannot say where to. It
  paints nothing more until the program has cleared the screen. Codex, `vim`
  and `less` clear it at once and the scene carries on. A shell at its prompt
  does not: the drops that were up stay until `clear`.
- **Ctrl-Z.** Codex cannot be suspended under the wrapper. It redraws and
  carries on.
- **Pictures.** While a program has a picture on the screen (Codex's `/pets`
  draws one), the scene rests until the screen is cleared, since the cells
  cannot say what a picture covers.
- **A selection.** Text selected with the mouse in the terminal may lose its
  highlight when a drop is painted near it.
- **A cursor restored that was never saved.** A program that restores the
  terminal's saved cursor without having saved one gets the place the wrapper
  last saved, not whatever the terminal held before.
- **Two questions at the start.** Even with no scene, the wrapper asks the
  terminal its background color and where its cursor is before Codex starts.
  The answers do not reach Codex and nothing shows. A terminal that answers
  neither costs a second, once, and the scene then waits for the program to
  clear the screen. An answer that comes later than that, as over a slow
  connection, reaches the program as if typed: a few stray characters, with no
  Enter among them.
- **A slow line.** A scene is 3 to 24 kilobytes a second of drawing in a
  window of 120 by 40, by the scene and how thick it falls. Over a slow
  connection, pick `light`.

## What was checked

On macOS, with Codex 0.166.0 not signed in, and with `vim`, `less`, `top`,
`zsh` and `sh`, each run under the wrapper on an emulated terminal and beside
the same run with no wrapper:

- With no scene, the screen is the same as Codex alone, and so are the bytes
  but for the two questions at the start.
- With a scene, every cell that differs is a drop in a cell Codex left blank,
  none of them beside its text; the drops move from frame to frame; the
  cursor is where Codex alone leaves it.
- After Codex prints a long output, in either layout, the scrollback and the
  screen hold Codex's text and nothing of the scene.
- A scene picked with `!clint scene ...` in Codex, or from another process,
  shows without a restart, and `off` takes it away.
- Through two changes of the window's size, and on exit, on Ctrl-C and on
  being killed, the terminal is left as Codex alone leaves it.

On Linux (Ubuntu) and macOS, a workflow runs Codex 0.180.0 at its sign-in
screen, alone and under the wrapper: with no scene the two screens match cell
for cell, and with one only blank cells change, none within two cells of text.

Not checked: by eye on a real terminal, where a terminal without synchronized
output may show the drawing in pieces; a signed-in session with a model
answering; pictures and selections, which are as described above by design
only. Windows is not supported.

## Develop

Everything is in `cli/`. `clint.ts` is the command line, and `scene` and
`help` run with nothing installed. `wrap.ts` finds the command and loads the
rest only when there is a terminal to paint on.

- `session.ts` runs the program on a pseudo-terminal and passes keys, sizes
  and signals along.
- `stream.ts` reads the program's output byte by byte: whether the terminal
  is between sequences, what can move the screen, what must be put back.
- `shadow.ts` keeps a terminal emulator fed with that output, to know which
  cells are blank, and which rows it cannot vouch for.
- `stage.ts` stands between the two: it holds a frame cut in two by the pipe,
  erases before the screen moves, and paints what `adapters/opencode/paint.ts`
  picks from the cells the scenes in `adapters/claude-code/hooks/` make.

```
cd cli
npm install
node --test
```

`stage.test.ts` stands a stage between a program and two emulated terminals,
one that gets the scene and one that does not, and has a made-up program write
whatever it likes: the two must end up alike. It tries 80 such programs;
`CLINT_SEEDS=1-5000 node --test stage.test.ts` tries more. `wrap.test.ts` runs
the real wrapper on a pseudo-terminal.

Should the emulator ever fail on what a program writes, the wrapper takes the
scene away and only passes things through from then on. Name a file in
`CLINT_DEBUG` to have it say why there.
