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

## Install

clint runs in Claude Code today. At the prompt of a terminal session:

```
/plugin install clint --marketplace breno/clint
```

Or from a shell:

```
claude plugin install clint --marketplace breno/clint
```

Answer `y` to add the marketplace, then pick a scope. Nothing shows until you
pick a scene.

## Use

```
/clint                                   what is showing, and the scenes
/clint scene <xmas|winter|chatsubo|off> [light|normal|heavy]
/xmas, /winter, /chatsubo                shortcuts: that scene on or off
```

- The backdrop shows in the fullscreen layout only (`/tui fullscreen`). The strip
  and the words show in either layout.
- The scene and how thick it falls are kept for the next session.
- During a long turn the spinner moves on to the scene's next word every 30
  seconds.
- Everything rests while the window is in the background, and nothing moves for
  someone who asked for reduced motion.

## Develop

The Claude Code plugin is in `claude-code/`.

```
claude --plugin-dir ./claude-code        run a session with it loaded from disk
claude plugin validate ./claude-code
claude plugin test ./claude-code
```

A scene is an entry in `claude-code/hooks/scenes.ts` plus the surface modules
that draw it, named in `claude-code/hooks/register.tsx`. The falls themselves
(`hooks/lib/snow.ts`, `hooks/lib/rain.ts`) are pure functions of the window's
size and the time.

## License

MIT. See `LICENSE`.
