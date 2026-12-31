# clint for Codex CLI

Scenes in `codex`, OpenAI's terminal coding agent. Codex gives a plugin no
place for a backdrop, so the scene is drawn from outside: `clint wrap codex`
runs Codex in a wrapper that paints the scene's backdrop into the cells Codex
leaves blank. The strip and the words go in Codex's footer, which Codex draws
itself. Either works without the other.

| Scene | Backdrop | Footer |
| --- | --- | --- |
| `xmas` | Steady snow | A strand of twinkling lights |
| `winter` | Snow that turns to rain in spells, and back | One row of the same snow and rain |
| `chatsubo` | Neon rain, with a band of static rolling down now and then | A flickering bar sign and its reflection |
| `inferno` | Embers that rise, cool and go out | A bed of coals with slow heat in it |
| `swamp` | Will-o'-the-wisps low over the water, and fireflies | Cattails and lily pads in rippling water, and now and then a pair of eyes |
| `matrix` | Green glyphs that rain down behind bright heads, and fade | One row of the same glyphs |

While a turn runs, the scene's word shows beside the strip. `clint words off`
leaves it out, and the strip and Codex's own words stay.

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

To remove it, delete that link, the clone, `~/.config/clint` and
`~/.cache/clint`, and take the alias below out of your shell's profile if you
added it.

### The footer

It needs Codex 0.178.0 or later (December 2026), and none of the packages above.
Add clint's server by its full path in your clone; the installer's clone is
`~/.local/share/clint`:

```
codex mcp add clint -- node ~/.local/share/clint/adapters/codex/footer.ts
```

Start Codex again, type `/statusline`, choose "Choose a status line provider",
pick `clint`, and press Esc to close the menu. Codex keeps the choice.

- It takes the place of the line where Codex shows the model and the folder.
  To have that back, pick "Default status line" in the same list. With no scene
  on, the footer is empty.
- Codex passes on few of your environment variables. If you set
  `XDG_CONFIG_HOME`, or `CLINT_THEME` for a light terminal, say so when you add
  it: `codex mcp add clint --env CLINT_THEME=light -- node ...`.
- To remove it, pick "Default status line", then `codex mcp remove clint`. The
  other way round, Codex says "Status line unavailable" until you pick.

## Use

```
clint scene chatsubo                     pick a scene
clint wrap codex                         run Codex with it falling around it
```

- `clint pick` shows the scenes one at a time, and Enter keeps the one
  showing. The first `clint wrap`, with no scene ever picked, opens it by
  itself before Codex starts.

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
clint scene <name|next|auto|off> [light|normal|heavy|storm]
clint words <on|off>                     the scene's word in the footer, or none
```

To switch while Codex runs:

- In Codex, start the line with `!`, which runs a terminal command with no
  model in between: `!clint scene winter`. On Codex 0.166.0 this ran, and
  the scene changed, under the default permissions and under
  `--sandbox read-only`.
- Or run `clint scene winter` in another terminal.

Either way the wrapper and the footer see it within about a second, with no
restart. The scene is kept in `~/.config/clint/state.json` (under
`$XDG_CONFIG_HOME` where that is set), which they and the status lines of the
Antigravity CLI and Cursor/Grok Build read. Claude Code and OpenCode each keep
their own.

`light`, `normal`, `heavy` and `storm` set how thick it falls. It starts at
`normal`, and a storm is faster too.

### The whole screen while you are away (experimental)

```
clint idle 5                             after 5 minutes, off, or nothing to ask
```

After that long with no key typed and no output from the program, the scene
takes the whole window: the backdrop, and the strip at the foot. A wrapper that
is running sees the setting within about a second. It needs a scene; with none,
nothing happens.

- **A key brings the work back, and only that.** It is not passed on to Codex,
  so a first Ctrl-C only wakes it. Nor is anything else typed, pasted or
  clicked until the keyboard has been still for a second. The same second
  holds after Codex's own output brings the work back.
- **It covers a question too.** If Codex is waiting for a yes or a no when the
  time comes, the scene is over the question until a key.
- **Output from Codex brings it back too**: first the screen, then the output.
  So does the window changing its size or going to the background, and Codex
  or the wrapper being ended.
- **It moves for five minutes, then holds still** until the key, and costs
  nothing.
- **On the main screen** (`codex --no-alt-screen`, a shell) the scene goes to
  the terminal's second screen, and the terminal itself keeps the first. The
  wrapper tries at the start whether the terminal has one, so a program that
  was already running when you first set `clint idle` needs a new start for
  this. It stays off where there is none, as in `screen` unless it is set up
  with `altscreen on`, and where the program keeps the terminal's saved cursor
  for itself.
- **On the second screen** (Codex as it starts, `vim`, `less`) there is no
  other to go to, so the wrapper writes the program's screen again, cell for
  cell. It does that only where it is sure of every cell. After a link, a wavy
  or colored underline, a picture, an emoji made of several characters or
  newer than 2016, or a row that runs on into the next, the screen is not
  taken until the program has cleared it.
- **Never with clint's own footer on**, which changes once a second, nor while
  anything else keeps writing: a clock, a spinner, some status lines.
- **Not kept:** a selection, and a place scrolled back to in the terminal's
  history.

### Colors

The wrapper asks the terminal for its background color as it starts, and
draws for a dark or a light one. Where the terminal does not say, it takes
`COLORFGBG`, and failing that a dark one. `CLINT_THEME=light` or
`CLINT_THEME=dark` settles it yourself.

It draws in 24-bit color where `COLORTERM` is `truecolor` or `24bit` and not
inside GNU screen, which cannot show it, and in the nearest of 256 colors
anywhere else. With `NO_COLOR` set, the scene is
drawn faint, in the terminal's own color.

## What the wrapper does, and does not do

- What Codex writes reaches the terminal byte for byte, and what you type
  reaches Codex the same: keys, the mouse, a paste. The wrapper only adds. The
  one exception is what is typed as `clint idle`'s full screen ends.
- A drop lands only in a cell that is blank and plain, with nothing written
  beside it, and never under the cursor.
- Before anything that can move what is on the screen (a scroll, a clear, a
  line inserted, the other screen) the scene is taken away, so none of it is
  carried into the scrollback, but for a window that changes size. It comes
  back once the screen has been still for a third of a second, or a second if
  it keeps moving.
- It never writes in the middle of one of Codex's sequences, nor inside a
  frame Codex has open. The cursor, the colors and a wrap owed at the right
  edge are left as Codex had them.
- It draws ten frames a second at most. On an Apple M1, a scene took 1 to 2%
  of one processor core in a window of 120 by 40, and up to 3% in one of 200 by
  60; with no scene it took next to none. An M5 Pro took 1 to 1.5%, and 2.5% in
  the larger window: little less, since the work is short and comes ten times a
  second. The wrapper holds 100 to 200 MB of memory on the M1, and about 100 MB
  on the M5 Pro; an hour of running on the M1 did not make it grow.
  `node cli/dev/cost.ts` measures it on your machine.
- It rests while the window is in the background, which Codex has the terminal
  tell it. A program that does not ask the terminal for that gets no rest.
- It knows nothing of reduced motion. `clint scene off` stops it.
- It exits with Codex's exit code. Run with its output piped, or from inside
  another `clint wrap`, it just runs the command.

## What the footer does, and does not do

- Codex runs `footer.ts` as an MCP server and asks it for the footer once a
  second, so the lights change once a second. It opens no connection: it reads
  the kept scene, and answers on its standard output.
- Codex does not say how wide the footer is. The strip is 76 columns, which
  fits a terminal of 80: on a wider one it ends there, and on a narrower one
  Codex cuts it off with "…".
- Codex shows one line of it, and not two, in a short window (14 rows did, 17
  did not) and in the inline layout (`--no-alt-screen`): the wire without its
  bulbs, or the sign without its reflection.
- It costs no tokens. Its one tool is marked as not for the model, and what
  Codex 0.180.0 sent with a prompt was as long with the footer as without.
- It is a Node process that runs as long as Codex keeps the session, and took
  50 to 90 MB of memory.
- The words are in the footer only. Codex's own "Working" stays as it is.

## What does not work

- **A window that changes size.** The terminal moves what is on it before the
  wrapper hears, drops included. Codex, `vim` and `less` draw themselves again.
  Around a shell the wrapper writes the screen again itself, a third of a
  second after the window has stopped changing, and the scene carries on. It
  does so for as long as the program runs once a scene has been on, also with
  the scene off. Lines that a smaller window had no room for come back in a
  larger one, up to 500 of them. The scrollback may keep a copy of the screen
  with bits of the scene in it, and links on the screen are lost.
- **Ctrl-Z.** Codex cannot be suspended under the wrapper. It redraws and
  carries on.
- **`kill -9`.** If the wrapper itself is killed that way, it cannot put the
  terminal back as it was, and what you type may not show: type `reset` and
  press Enter.
- **Pictures.** While a program has a picture on the screen (Codex's `/pets`
  draws one), the scene rests until that screen is cleared, since the cells
  cannot say what a picture covers. Nor does the wrapper then write the screen
  again after a change of size.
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
  connection, is dropped too, in whatever order they come: the first answer to
  each question is the wrapper's, and any after it goes to the program, which
  may have asked the same. Until then, keys that look like the start of an
  answer (Alt with a bracket, and a digit right after) wait a seventh of a
  second. With `clint idle` set, and in GNU screen, there is one more: the
  wrapper goes to the terminal's second screen and back, and asks whether it was
  there and where the cursor is. GNU screen has none unless it is told to
  (`altscreen on`), and what `vim` leaves on its only one then stays as it is.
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

The footer was checked on macOS with Codex 0.180.0, not signed in, on an
emulated terminal:

- Added and picked as above, it shows each scene in its colors, in 24-bit color
  and in 256, and changes to another scene, or to none, while Codex runs.
- The word shows during a command run with `!`, and during a turn answered by a
  stand-in for the model on the same machine. It goes when the turn ends.
- Under `clint wrap codex` it shows with the backdrop, which keeps falling.

Not checked: the footer in a signed-in session, on Linux, or in a Codex older
than 0.180.0; by eye on a real terminal, where a terminal without synchronized
output may show the drawing in pieces; a signed-in session with a model
answering; pictures and selections, which are as described above by design
only. Windows is not supported.

## Develop

The footer is `footer.ts` here, and draws with the Antigravity adapter's
`strip.ts`. `node --test adapters/codex/*.test.ts` from the repository's root
runs the server and holds what it answers to Codex's limits.

Everything else is in `cli/`. `clint.ts` is the command line, and `scene` and
`help` run with nothing installed. `wrap.ts` finds the command and loads the
rest only when there is a terminal to paint on.

- `session.ts` runs the program on a pseudo-terminal and passes keys, sizes
  and signals along.
- `stream.ts` reads the program's output byte by byte: whether the terminal
  is between sequences, what can move the screen, what must be put back.
- `shadow.ts` keeps a terminal emulator fed with that output, to know which
  cells are blank, and which rows it cannot vouch for.
- `wake.ts` keeps what is typed as `clint idle`'s full screen ends from the
  program. `width.ts` has the characters every terminal gives the same width.
- `stage.ts` stands between the two: it holds a frame cut in two by the pipe,
  erases before the screen moves, and paints what `adapters/opencode/paint.ts`
  picks from the cells the scenes in `adapters/claude-code/hooks/` make.
- `play.ts` is `clint play`: it draws a scene alone, with no program under it.
  `pick.ts` is `clint pick`, which goes through the scenes on the same drawing.
- `doctor.ts` is `clint doctor`, with the oldest version of each program that
  the main README gives.

```
cd cli
npm ci --ignore-scripts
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
