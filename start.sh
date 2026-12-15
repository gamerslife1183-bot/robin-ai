#!/usr/bin/env bash
# Start Robin.ai on this computer: http://localhost:4477
cd "$(dirname "$0")"
[ -d node_modules ] || npm ci --omit=dev --no-audit --no-fund
( sleep 1.5; if command -v open >/dev/null; then open http://localhost:4477; elif command -v xdg-open >/dev/null; then xdg-open http://localhost:4477 >/dev/null 2>&1; fi ) &
exec node server.js
