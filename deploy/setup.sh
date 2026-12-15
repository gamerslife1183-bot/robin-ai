#!/usr/bin/env bash
# Robin.ai server setup for an Oracle Cloud Always Free VM (Ubuntu 22.04 / 24.04, ARM or AMD).
# Safe to run again: it updates the app and keeps your data, accounts and keys.
#
#   sudo bash setup.sh --ip <public ip> [--domain robin.example.com]
#
# Without --domain it uses <ip>.sslip.io, a free name that points at your IP, so HTTPS still works.
set -euo pipefail

IP=""
DOMAIN=""
while [ $# -gt 0 ]; do
  case "$1" in
    --ip) IP="${2:-}"; shift 2 ;;
    --domain) DOMAIN="${2:-}"; shift 2 ;;
    *) echo "Unknown option: $1"; exit 1 ;;
  esac
done

[ "$(id -u)" -eq 0 ] || { echo "Run with sudo."; exit 1; }
command -v apt-get >/dev/null || { echo "This script needs an Ubuntu image (apt). Pick Canonical Ubuntu when creating the VM."; exit 1; }

SRC="$(cd "$(dirname "$0")/.." && pwd)"
APP=/opt/robin
DATA=/var/lib/robin
ENVF=/etc/robin/robin.env
export DEBIAN_FRONTEND=noninteractive

step() { printf '\n\033[1;38;5;209m==> %s\033[0m\n' "$*"; }

if [ -z "$IP" ]; then IP="$(curl -fsS --max-time 5 https://api.ipify.org || true)"; fi
if [ -z "$DOMAIN" ]; then
  [ -n "$IP" ] || { echo "Could not find the public IP. Pass --ip <address>."; exit 1; }
  DOMAIN="$(echo "$IP" | tr '.' '-').sslip.io"
fi
URL="https://$DOMAIN"

step "Installing system packages (ffmpeg, Caddy web server)"
apt-get update -y
apt-get install -y ca-certificates curl gnupg ffmpeg fonts-dejavu-core iptables-persistent
if ! apt-get install -y caddy; then
  # Older Ubuntu: use Caddy's own package repository.
  curl -fsSL https://dl.cloudsmith.io/public/caddy/stable/gpg.key | gpg --dearmor --yes -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
  curl -fsSL https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt > /etc/apt/sources.list.d/caddy-stable.list
  apt-get update -y && apt-get install -y caddy
fi

if ! command -v node >/dev/null || [ "$(node -p 'process.versions.node.split(".")[0]')" -lt 20 ]; then
  step "Installing Node.js 24"
  curl -fsSL https://deb.nodesource.com/setup_24.x | bash -
  apt-get install -y nodejs
fi
echo "node $(node -v), $(ffmpeg -version | head -1 | cut -d' ' -f1-3)"

# Small VMs (1 GB RAM) need swap or ffmpeg can run out of memory.
if [ "$(awk '/MemTotal/ {print int($2/1024)}' /proc/meminfo)" -lt 3000 ] && ! swapon --show | grep -q .; then
  step "Adding 2 GB swap"
  fallocate -l 2G /swapfile && chmod 600 /swapfile && mkswap /swapfile && swapon /swapfile
  grep -q '^/swapfile' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi

step "Installing Robin into $APP"
id robin >/dev/null 2>&1 || useradd --system --home "$DATA" --shell /usr/sbin/nologin robin
mkdir -p "$DATA" /etc/robin
rm -rf "$APP.new"
mkdir -p "$APP.new"
( cd "$SRC" && tar --exclude=./data --exclude=./node_modules -cf - . ) | tar -xf - -C "$APP.new"
( cd "$APP.new" && npm ci --omit=dev --no-audit --no-fund )
rm -rf "$APP.old"
[ -d "$APP" ] && mv "$APP" "$APP.old"
mv "$APP.new" "$APP"
rm -rf "$APP.old"
chown -R root:root "$APP"
chown -R robin:robin "$DATA"
chmod 750 "$DATA"

NEW_PASSWORD=""
if [ ! -f "$ENVF" ]; then
  step "Creating settings and a one-time setup code"
  NEW_PASSWORD="$(head -c 32 /dev/urandom | base64 | tr -dc 'A-Za-z0-9' | head -c 20)"
  cat > "$ENVF" <<EOF
# Robin.ai settings. After editing: sudo systemctl restart robin
# Needed once, to create the owner account on first visit.
ROBIN_SETUP_CODE=$NEW_PASSWORD
# Optional: Sign in with Google (see DEPLOY.md). Can also be set in the app.
GOOGLE_CLIENT_ID=
PUBLIC_URL=$URL
HOST=127.0.0.1
PORT=4477
DATA_DIR=$DATA
NODE_ENV=production
EOF
else
  sed -i "s#^PUBLIC_URL=.*#PUBLIC_URL=$URL#" "$ENVF"
fi
chmod 600 "$ENVF"

step "Starting Robin as a service"
cat > /etc/systemd/system/robin.service <<EOF
[Unit]
Description=Robin.ai
After=network-online.target
Wants=network-online.target

[Service]
User=robin
Group=robin
EnvironmentFile=$ENVF
WorkingDirectory=$APP
ExecStart=/usr/bin/node server.js
Restart=always
RestartSec=3
NoNewPrivileges=true
ProtectSystem=full
ProtectHome=true
PrivateTmp=true
ReadWritePaths=$DATA

[Install]
WantedBy=multi-user.target
EOF
systemctl daemon-reload
systemctl enable robin >/dev/null 2>&1
systemctl restart robin

step "Setting up HTTPS for $DOMAIN"
cat > /etc/caddy/Caddyfile <<EOF
$DOMAIN {
	encode gzip
	reverse_proxy 127.0.0.1:4477
}
EOF
systemctl enable caddy >/dev/null 2>&1
systemctl restart caddy

step "Opening ports 80 and 443 in the VM firewall"
for p in 80 443; do
  iptables -C INPUT -p tcp -m state --state NEW --dport "$p" -j ACCEPT 2>/dev/null ||
    iptables -I INPUT 1 -p tcp -m state --state NEW --dport "$p" -j ACCEPT
done
netfilter-persistent save >/dev/null 2>&1 || true

sleep 2
if curl -fsS -o /dev/null http://127.0.0.1:4477/login; then
  echo "Robin is running."
else
  echo "Robin did not answer yet. See the log with: sudo journalctl -u robin -n 50"
fi

printf '\n\033[1;32mDone.\033[0m Open: %s\n' "$URL"
if [ -n "$NEW_PASSWORD" ]; then
  printf 'Setup code: \033[1m%s\033[0m  (enter it once to create the owner account; also stored in %s)\n' "$NEW_PASSWORD" "$ENVF"
else
  echo "Your accounts are unchanged."
fi
echo "If the page does not load in a minute, open ports 80 and 443 in the Oracle console (see DEPLOY.md, step 2)."
