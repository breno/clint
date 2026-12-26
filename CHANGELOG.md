# Changelog

## Unreleased

- The installer opens with the chatsubo bar sign coming on, where it runs on a
  terminal.
- `clint wrap` ends when its terminal is closed. It used to stay behind, doing
  nothing.
- `clint wrap` leaves the terminal as it found it when it is sent SIGQUIT, and
  no longer opens Node's debugger on SIGUSR1.
- The installer leaves a `clint` in `~/.local/bin` alone when it is a link to
  some other program.
- The agents workflow runs all five programs, OpenCode 1 and 2 and Cursor/Grok
  Build among them, and once a week tries the newest version of each.
- The README gives the oldest version of Antigravity CLI and Cursor/Grok Build
  that clint works with, what Codex can draw since 0.178.0, and what a scene
  costs under `clint wrap`.
- In the Antigravity CLI and Cursor/Grok Build, the `/clint` skill has the
  model pass on only the words the command takes. Anything else typed or pasted
  after `/clint` stays out of the command it runs.
- In Claude Code, switching between `xmas` and `winter` now starts the snow
  afresh.
- A scene is one folder now. Adding one is that folder, a line in the list of
  scenes, one command, and two lines for its shortcut in Claude Code:
  `CONTRIBUTING.md` has the steps.

## 1.0.0

First release.

- Three scenes: `xmas`, `winter` and `chatsubo`.
- For Claude Code, OpenCode 1 and 2, Antigravity CLI, Cursor/Grok Build, and
  Codex or any other terminal program through `clint wrap`.
- An installer, `install.sh`, for the `clint` command and the Claude Code
  plugin.
