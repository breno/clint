# Changelog

## Unreleased

- `clint play` and `clint pick` no longer leave their last frame on a terminal
  that has no second screen, as GNU screen comes.
- Under `clint wrap`, lines that a smaller window had no room for come back when
  it is made larger again.
- After a scene was on under `clint wrap`, turning it off and changing the
  window's size no longer brings old drops back, nor moves text out of view in
  tmux.
- Under `clint wrap` in GNU screen, the scene no longer wipes letters of what
  `vim` and the like leave on the screen when they quit.
- Where the scenes show unasked, a key that was typed before they could be seen,
  as over a slow connection, no longer answers for you. It goes to the program,
  and you are asked again the next time.

## 1.1.0

- A fourth fall, `storm`: several times as thick as `heavy`, and faster, as in
  `clint scene winter storm`.
- A new scene, `matrix`: green glyphs that rain down behind bright heads and
  fade.
- In a very large window, Claude Code shows more of a thick fall than it did.
- `clint pick` shows the scenes one at a time, as `clint play` shows one. The
  arrows go through them, and Enter keeps the one showing.
- Claude Code and OpenCode start with the scene that `clint pick` or
  `clint scene` kept, until they have kept one of their own.
- Where no scene was ever picked, Claude Code and OpenCode say once how to pick
  one: `/clint xmas` in Claude Code, `/clint` in OpenCode.
- In OpenCode 1, each scene shows as you move through the list that `/clint`
  opens. Enter keeps it, and closing the list puts back what was showing.
- The installer shows the scenes at its end, the first time, where it runs on
  a terminal: Enter keeps the one showing, and any other key skips it. With no
  key in 30 seconds it skips by itself.
- Where the scenes show unasked, at the installer's end and at the first
  `clint wrap`, `CLINT_NO_PICKER=1` stops it, and so does `CI`. It does not
  open for a pipe, in a window under 48 columns by 12 rows, or where keys were
  typed ahead. Where it does not open, nothing is kept, so it asks later.
- The first `clint wrap`, where no scene was ever picked, shows the scenes
  before it starts the program. Enter keeps the one showing. Any other key, or
  30 seconds with no key, starts the program with no scene, says how to pick
  one later, and does not ask again. Keys typed ahead go to the program.
- `next` goes to the scene after the one showing, round the end: `/clint next`
  in Claude Code and OpenCode 2, `clint scene next` everywhere else. From no
  scene it is the first, and under `auto` the one after the scene that is due.
- The scenes have no shortcuts of their own any more: `/clint` is the one slash
  command clint adds. What was `/xmas` is `/clint xmas`, and `/clint off` turns
  a scene off. In OpenCode 1, pick either from the list that `/clint` opens.
- Under `clint wrap`, a window that changes size around a plain shell no longer
  keeps bits of the scene, loses text from the screen, or stops the scene.
- In GNU screen, `clint wrap` no longer types the terminal's answer about its
  color into the program, which also ended `clint play` at once, and scenes
  have their own colors.
- `clint doctor` hears the background color in GNU screen, and does not leave
  the answer to the shell.
- With the scene off again, `clint wrap` leaves the blank parts of the screen as
  it found them, so a smaller window no longer spreads out or scrolls away what
  is on it. Inside tmux it still may.
- In Claude Code, a backdrop or strip that the program stopped drawing, as it
  does when the computer stalls for a second, comes back when the scene is
  turned off and on again.
- The installer opens with the chatsubo bar sign coming on, where it runs on a
  terminal.
- The installer ends on what to type to pick a scene: `/clint xmas` in Claude
  Code, `/clint` in OpenCode, and `clint scene xmas` everywhere else.
- `clint wrap` ends when its terminal is closed. It used to stay behind, doing
  nothing.
- `clint wrap` leaves the terminal as it found it when it is sent SIGQUIT, and
  no longer opens Node's debugger on SIGUSR1.
- The installer leaves a `clint` in `~/.local/bin` alone when it is a link to
  some other program.
- The agents workflow runs all five programs, OpenCode 1 and 2 and Cursor/Grok
  Build among them, and once a week tries the newest version of each.
- The README gives the oldest version of Antigravity CLI and Cursor/Grok Build
  that clint works with, and what a scene costs under `clint wrap`.
- In the Antigravity CLI and Cursor/Grok Build, the `/clint` skill has the
  model pass on only the words the command takes. Anything else typed or pasted
  after `/clint` stays out of the command it runs.
- In Claude Code, switching between `xmas` and `winter` now starts the snow
  afresh.
- A scene is one folder now. Adding one is that folder, a line in the list of
  scenes, and one command: `CONTRIBUTING.md` has the steps.
- The installer stops, before it writes anything, when it is run as root in
  somebody else's home, as `sudo` can have it.
- The Cursor/Grok Build steps name clint's folder in full. The `clint-*` they
  gave before could match another plugin. If your `~/.grok/config.toml` has it,
  put `clint-d9b738cf` in its place.
- Codex shows the strip and the words too, in its footer: `codex mcp add clint
  -- node <clone>/adapters/codex/footer.ts`, then pick clint in `/statusline`.
  It needs Codex 0.178.0 or later, and takes the place of Codex's own line.
- `clint wrap` no longer passes a terminal's late answers to its own two
  questions on to the program as if typed.
- Under `clint wrap`, the scene shows on a first screen that ends on the very
  last cell, as Cursor/Grok Build's sign-in screen does. It used to wait for a
  key.
- A scene under `clint wrap` takes less processor time. What it draws is the
  same.
- The README says what a scene costs in OpenCode: 1 to 4% of one processor
  core on an Apple M1. `node cli/dev/cost.ts opencode` measures it, and
  `node cli/dev/cost.ts pid <number>` measures a program that is already
  running, such as a Claude Code session.
- OpenCode 2 needs 2.0.23 or later: earlier versions do not load the plugin.
- The agents workflow can be started on the oldest version of each program that
  the README allows.
- When the weekly run on the newest versions fails, an issue opens by itself,
  and closes when one passes.
- `clint doctor` says what there is to know when a scene does not show: the
  versions of Node, clint and the five programs against the oldest that work,
  what of clint is set up in each, and what the terminal answers. It only reads,
  and its lines are made to paste into a report.
- `clint play [scene] [light|normal|heavy|storm]` shows a scene alone in the terminal,
  with no agent: to try one, or to see one while writing it. Any key ends it.
- In Claude Code, a scene takes its colors for a light theme when you pick one
  in `/theme`. It used to keep the ones for a dark theme. With the "Auto" theme
  Claude Code does not say which it is: `CLINT_THEME=light claude` settles it.
- The `chatsubo` rain has colors for a light theme, in every program.
- In Claude Code and OpenCode the backdrop follows the work: it falls a good
  half thicker while a turn runs, and calms when the agent is done.
- `clint scene auto` picks the scene by the date and the hour: `xmas` from 1
  December to 6 January, else `chatsubo` from 20:00 to 6:00, else `winter`. It
  changes by itself, in every program.
- `clint words off` keeps the scene and leaves your agent its own words, as in
  "Thinking"; `clint words on` brings the scene's back. It is `/clint words off`
  in Claude Code, Antigravity CLI and Cursor/Grok Build. It stays as you set it
  when the scene changes. In a status line and in Codex's footer the strip then
  stands alone. OpenCode has no words to change.
- `clint doctor` says when the scene's words are turned off.
- `clint idle <minutes>`, experimental: under `clint wrap`, after that long with
  no key and no output, the scene takes the whole screen. A key or the program's
  output brings the work back. It is off unless you set it, and `clint idle off`
  turns it off again.
- What is typed as the screen comes back is not passed on to the program until
  the keyboard has been still for a second.
- The screen is left alone where clint cannot be sure of giving it back as it
  was.
- The `clint` command starts faster and each `clint wrap` takes roughly half
  the memory: Node's compiled copies of clint's files are kept in
  `~/.cache/clint`.
- The scene no longer leaves the wrong background color behind after a program
  erases the screen from its last cell.
- Colors are put back in shorter sequences, which older terminals and the one
  inside Vim need.
- `clint idle`: a paste that is cut off no longer holds the keyboard, typed keys
  that spell a terminal's answer are kept back like any other, and a terminal
  that says it has no second screen is believed.
- Under `clint wrap`, the cursor no longer ends up a row or a few columns off
  when a program restores a cursor it saved before a resize or a reset, or
  while clint could not tell where it was. The scene waits until the program
  places the cursor again.
- Under `clint wrap`, a letter at the end of a full row no longer turns into a
  line after a program that uses line drawing restores the cursor or leaves the
  other screen.
- A new scene, `inferno`: embers that rise and go out, a bed of coals, and
  words after Dante.
- A new scene, `swamp`: will-o'-the-wisps low over rippling water, fireflies,
  and now and then a pair of eyes.
- In a status line, a scene's word keeps its place while the strip beside it
  moves.

## 1.0.0

First release.

- Three scenes: `xmas`, `winter` and `chatsubo`.
- For Claude Code, OpenCode 1 and 2, Antigravity CLI, Cursor/Grok Build, and
  Codex or any other terminal program through `clint wrap`.
- An installer, `install.sh`, for the `clint` command and the Claude Code
  plugin.
