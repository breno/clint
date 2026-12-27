#!/bin/sh
# Installs clint, or brings it up to date:
#
#   curl -fsSL https://raw.githubusercontent.com/breno/clint/main/install.sh | sh
#
# It needs git, and Node 22.18 or later. It does these things and no others:
#
#   1. Clones https://github.com/breno/clint into ~/.local/share/clint, or
#      pulls where that is there already.
#   2. Fetches the packages `clint wrap` draws with, as their lockfile pins
#      them and with their install scripts off.
#   3. Links the `clint` command into ~/.local/bin.
#   4. The first time, on a terminal, shows the scenes with `clint pick`, to
#      pick one. Enter keeps the one showing, in ~/.config/clint/state.json.
#      Any other key skips it, and so do 30 seconds with no key.
#   5. Adds the plugin to Claude Code, where that is installed, with Claude
#      Code's own command.
#   6. Says what is left to do by hand for each other program it finds.
#
# It asks for no password, needs no root, and edits no settings file itself. Run
# as root in somebody else's home, as sudo can have it, it stops at once.
# CLINT_HOME names another folder for the clone, and CLINT_BIN another for the
# link. CLINT_NO_PICKER set to anything leaves step 4 out, and so does CI.

set -eu

REPO="${CLINT_REPO:-https://github.com/breno/clint}"

say() {
  printf '%s\n' "$*"
}

fail() {
  printf 'clint: %s\n' "$*" >&2
  exit 1
}

has() {
  command -v "$1" >/dev/null 2>&1
}

# Whether clint's link may go at this path: nothing is there, or a link to a
# clint is, this clone's or another's. Some other program's `clint` is left.
free() {
  if [ -L "$1" ]; then
    case $(readlink "$1") in
      */cli/bin/clint) return 0 ;;
    esac
    return 1
  fi
  [ ! -e "$1" ]
}

# The bar sign of the chatsubo scene, with clint's name in it, and under it
# what the wet ground gives back. A frame is seven of a terminal's 256 colors:
# one for each letter of the name, then the word, then OPEN.
ink() {
  printf '\033[38;5;%sm%s' "$1" "$2"
}

tubes() {
  ink 96 '  ╺━ ' && ink "$1" 'c ' && ink "$2" 'l ' && ink "$3" 'i ' && ink "$4" 'n ' && ink "$5" 't '
  ink 96 '━╸   ' && ink "$6" 's c e n e s   ' && ink "$7" 'OPEN'
  printf '\033[0m\n'
  ink 53 '     c l i n t      ' && ink 23 's c e n e s   ' && ink 94 'OPEN'
  printf '\033[0m\n'
}

# Whether this is a terminal to draw on: what is said goes to one, and not
# where NO_COLOR asks for no color. Nor on one narrower than the sign, where its
# rows would wrap and could not be drawn over. A terminal can be there with
# nobody at it, as where an agent or a script runs this on one.
seen() {
  [ -t 1 ] && [ -z "${NO_COLOR:-}" ] && [ "${TERM:-dumb}" != dumb ] || return 1
  size=$( (stty size </dev/tty) 2>/dev/null) || return 1
  [ "${size#* }" -ge 40 ] 2>/dev/null
}

# The sign comes on, tube by tube, in about a second and a half.
sign() {
  seen || return 0
  tubes 53 53 53 53 53 23 94
  while read -r c l i n t word open; do
    sleep 0.1 2>/dev/null || :
    printf '\033[2A'
    tubes "$c" "$l" "$i" "$n" "$t" "$word" "$open"
  done <<'FRAMES'
53 53 53 53 53 23 94
53 53 53 53 53 23 94
126 53 53 53 53 23 94
206 126 53 53 53 23 94
206 206 126 53 53 23 94
206 206 53 126 53 23 94
206 206 53 206 126 23 94
206 206 126 206 206 23 94
206 206 53 206 206 30 94
206 206 206 206 206 87 94
206 206 53 206 206 87 94
206 206 206 206 206 87 94
206 206 206 206 206 87 215
206 206 206 206 206 87 94
206 206 206 206 206 87 215
FRAMES
  say ''
}

# All of it is in one function, called on the last line: a download that was
# cut short then runs nothing.
main() {
  # sudo can leave HOME as it was. The files would then be root's in a person's own folders, where
  # that person could not change them, and the git, npm and claude found on the PATH would run as root.
  if [ "$(id -u)" = 0 ] && [ ! -O "$HOME" ]; then
    fail "this is root, and $HOME is somebody else's home. Run it as yourself, without sudo."
  fi

  home="${CLINT_HOME:-${XDG_DATA_HOME:-$HOME/.local/share}/clint}"
  bin="${CLINT_BIN:-$HOME/.local/bin}"

  has git || fail 'git is needed, and was not found.'
  has node || fail 'Node 22.18 or later is needed, and node was not found.'
  node -e 'const [major, minor] = process.versions.node.split(".").map(Number); process.exit(major > 22 || (major === 22 && minor >= 18) ? 0 : 1)' ||
    fail "Node 22.18 or later is needed, and this is $(node --version)."

  sign
  first=
  if [ -d "$home/.git" ]; then
    git -C "$home" pull --quiet --ff-only || fail "$home could not be brought up to date."
  elif [ -e "$home" ]; then
    fail "$home is there and is not a clone of clint. Move it, or name another folder in CLINT_HOME."
  else
    mkdir -p "$(dirname "$home")"
    git clone --quiet --depth 1 "$REPO" "$home" || fail "$REPO could not be cloned."
    first=1
  fi
  say "clint is in $home"

  if has npm && (cd "$home/cli" && npm ci --ignore-scripts --omit=dev --no-audit --no-fund >/dev/null 2>&1); then
    say 'The packages `clint wrap` draws with are in.'
  else
    say 'The packages `clint wrap` draws with could not be fetched. Scenes still switch, and'
    say "wrap runs a program with no backdrop until this works: cd $home/cli && npm ci --ignore-scripts"
  fi

  mkdir -p "$bin"
  if free "$bin/clint"; then
    ln -sf "$home/cli/bin/clint" "$bin/clint"
    say "The clint command is $bin/clint"
  else
    say "$bin/clint is there and is not clint's, so it was left as it is."
  fi
  case ":$PATH:" in
    *":$bin:"*) ;;
    *) say "$bin is not on your PATH: add it, or call the command by its full path." ;;
  esac

  # The first time, a person looks through the scenes now, and one key skips it. `clint pick once`
  # opens only where no scene was ever picked, never where CI or CLINT_NO_PICKER is set, and leaves
  # by itself where no key comes. Where it does not open, it says nothing and keeps nothing. Its
  # keys come from the terminal: this script may be what `sh` reads from a pipe.
  if [ -n "$first" ] && seen; then
    "$home/cli/bin/clint" pick once </dev/tty || :
  fi

  say ''
  if has claude; then
    if claude plugin install clint --marketplace "$home" >/dev/null 2>&1; then
      say 'Claude Code: the plugin is added. In a new session, pick a scene: /clint xmas'
    else
      say 'Claude Code: the plugin could not be added. It needs Claude Code 2.1.331 or later. To try again:'
      say "  claude plugin install clint --marketplace $home"
    fi
  fi
  if has opencode; then
    say "OpenCode: name this folder in its config, as README.md says under OpenCode: $home/adapters/opencode"
    say '  Then, in a new session, pick a scene from the list: /clint'
  fi
  if has agy; then
    say 'Antigravity CLI: start it as `clint wrap agy`. For the strip, set its status line command,'
    say "  as README.md says under Antigravity CLI: node $home/adapters/agy/statusline.ts"
  fi
  if has grok; then
    say 'Cursor/Grok Build: start it as `clint wrap grok`. For the strip, set its status line command,'
    say "  as README.md says under Cursor/Grok Build: node $home/adapters/grok/statusline.ts"
  fi
  if has codex; then
    say 'Codex: start it as `clint wrap codex`. For the strip, in 0.178.0 or later, run this and pick clint'
    say "  in /statusline, as README.md says under Codex: codex mcp add clint -- node $home/adapters/codex/footer.ts"
  fi
  say 'Any other program: clint wrap <command>'
  say ''
  say 'A session that is already open does not have clint: start your agent again.'
  case $("$home/cli/bin/clint" scene 2>/dev/null) in
    'Scene: off.'* | '') say 'Nothing shows until you pick a scene. Where no line above says how: clint scene xmas' ;;
  esac
  say '`clint pick` shows the scenes one at a time, and `clint scene` lists them all.'
}

main "$@"
