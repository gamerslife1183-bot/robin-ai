#!/usr/bin/env bash
# Robin.ai installer for macOS and Linux. Installs and runs Robin on THIS computer only.
#   curl -fsSL https://raw.githubusercontent.com/gamerslife1183-bot/robin-ai/main/install.sh | bash
# Run it again any time to update. Your keys, media and chats are kept.
set -euo pipefail
REPO="gamerslife1183-bot/robin-ai"
BRANCH="main"
DIR="${ROBIN_DIR:-$HOME/Robin.ai}"

say() { printf '\033[1;38;5;209m==> %s\033[0m\n' "$*"; }
have() { command -v "$1" >/dev/null 2>&1; }

if ! have node || [ "$(node -p 'process.versions.node.split(".")[0]')" -lt 20 ]; then
  echo "Robin needs Node.js 20 or newer."
  if [ "$(uname)" = "Darwin" ] && have brew; then echo "  Install it with:  brew install node"; else echo "  Get it from https://nodejs.org (LTS)"; fi
  exit 1
fi
if ! have ffmpeg; then
  echo "Note: ffmpeg is missing. Robin runs, but stitching, captions and the timeline need it."
  if [ "$(uname)" = "Darwin" ]; then echo "  Install:  brew install ffmpeg"; else echo "  Install:  sudo apt install ffmpeg   (or your distro's package manager)"; fi
fi
have curl || { echo "curl is needed."; exit 1; }
have tar || { echo "tar is needed."; exit 1; }

say "Downloading Robin.ai"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT
curl -fsSL "https://github.com/$REPO/archive/refs/heads/$BRANCH.tar.gz" | tar -xz -C "$TMP"
SRC="$(find "$TMP" -mindepth 1 -maxdepth 1 -type d | head -1)"

mkdir -p "$DIR"
find "$DIR" -mindepth 1 -maxdepth 1 ! -name data ! -name node_modules -exec rm -rf {} +
( cd "$SRC" && tar --exclude=./data -cf - . ) | tar -xf - -C "$DIR"

say "Installing packages"
( cd "$DIR" && npm ci --omit=dev --no-audit --no-fund )
chmod +x "$DIR/start.sh"

[ -n "${ROBIN_NO_START:-}" ] && { say "Installed in $DIR"; exit 0; }
say "Starting Robin at http://localhost:4477 (Ctrl+C to stop; start again later with: $DIR/start.sh)"
exec "$DIR/start.sh"
