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
#   4. Adds the plugin to Claude Code, where that is installed, with Claude
#      Code's own command.
#   5. Says what is left to do by hand for each other program it finds.
#
# It asks for no password, runs nothing as root, and edits no settings file
# itself. CLINT_HOME names another folder for the clone, and CLINT_BIN another
# for the link.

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

# All of it is in one function, called on the last line: a download that was
# cut short then runs nothing.
main() {
  home="${CLINT_HOME:-${XDG_DATA_HOME:-$HOME/.local/share}/clint}"
  bin="${CLINT_BIN:-$HOME/.local/bin}"

  has git || fail 'git is needed, and was not found.'
  has node || fail 'Node 22.18 or later is needed, and node was not found.'
  node -e 'const [major, minor] = process.versions.node.split(".").map(Number); process.exit(major > 22 || (major === 22 && minor >= 18) ? 0 : 1)' ||
    fail "Node 22.18 or later is needed, and this is $(node --version)."

  if [ -d "$home/.git" ]; then
    git -C "$home" pull --quiet --ff-only || fail "$home could not be brought up to date."
  elif [ -e "$home" ]; then
    fail "$home is there and is not a clone of clint. Move it, or name another folder in CLINT_HOME."
  else
    mkdir -p "$(dirname "$home")"
    git clone --quiet --depth 1 "$REPO" "$home" || fail "$REPO could not be cloned."
  fi
  say "clint is in $home"

  if has npm && (cd "$home/cli" && npm ci --ignore-scripts --omit=dev --no-audit --no-fund >/dev/null 2>&1); then
    say 'The packages `clint wrap` draws with are in.'
  else
    say 'The packages `clint wrap` draws with could not be fetched. Scenes still switch, and'
    say "wrap runs a program with no backdrop until this works: cd $home/cli && npm ci --ignore-scripts"
  fi

  mkdir -p "$bin"
  if [ -e "$bin/clint" ] && [ ! -L "$bin/clint" ]; then
    say "$bin/clint is there and is not a link, so it was left as it is."
  else
    ln -sf "$home/cli/bin/clint" "$bin/clint"
    say "The clint command is $bin/clint"
  fi
  case ":$PATH:" in
    *":$bin:"*) ;;
    *) say "$bin is not on your PATH: add it, or call the command by its full path." ;;
  esac

  say ''
  if has claude; then
    if claude plugin install clint --marketplace "$home" >/dev/null 2>&1; then
      say 'Claude Code: the plugin is added. In a new session: /clint xmas'
    else
      say 'Claude Code: the plugin could not be added. It needs Claude Code 2.1.331 or later. To try again:'
      say "  claude plugin install clint --marketplace $home"
    fi
  fi
  if has opencode; then
    say "OpenCode: name this folder in its config, as README.md says under OpenCode: $home/adapters/opencode"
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
    say 'Codex: start it as `clint wrap codex`.'
  fi
  say 'Any other program: clint wrap <command>'
  say ''
  say 'A session that is already open does not have clint: start your agent again.'
  say 'Nothing shows until you pick a scene: clint scene xmas (or winter, chatsubo, off)'
}

main "$@"
