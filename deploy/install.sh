#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
root=$(pwd -P)
user=$(id -un)
if (( EUID == 0 )); then
  echo 'Run ./deploy/install.sh as the Pi user. The installer invokes sudo for systemd.' >&2
  exit 1
fi
for cmd in node npm curl sudo systemctl; do
  command -v "$cmd" >/dev/null || { echo "Missing command: $cmd" >&2; exit 1; }
done
node=$(command -v node)
node -e 'const [major,minor]=process.versions.node.split(".").map(Number); if(major<22 || major===22 && minor<12) process.exit(1)' ||
  { echo 'Activate Node.js 22.12 or newer first.' >&2; exit 1; }
# Only substitute simple absolute paths into the privileged unit file.
if [[ ! $user =~ ^[a-zA-Z_][a-zA-Z0-9_-]*$ || ! $root =~ ^/[a-zA-Z0-9_./-]+$ || ! $node =~ ^/[a-zA-Z0-9_./-]+$ ]]; then
  echo 'Use a simple account name and absolute checkout and Node paths without spaces or special characters.' >&2
  exit 1
fi
if [[ ! -f .env ]]; then
  echo 'No root .env found. Local riding works without connected services.'
fi
npm ci --include=dev
npm run build
node --input-type=module -e 'import {loadSite} from "./server/http.mjs"; loadSite(process.cwd())'
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
sed -e "s|@USER@|$user|g" -e "s|@ROOT@|$root|g" -e "s|@NODE@|$node|g" deploy/traini.service > "$tmp/traini.service"
sudo install -o root -g root -m 0644 "$tmp/traini.service" /etc/systemd/system/traini.service
sudo systemctl daemon-reload
sudo systemctl enable traini.service
sudo systemctl restart traini.service
for attempt in {1..15}; do
  if systemctl is-active --quiet traini.service &&
     [[ $(curl --noproxy '*' -fs --max-time 2 http://127.0.0.1:5173/health) == '{"status":"ok"}' ]]; then
    echo 'TrainiApp is running and enabled at boot. Open http://localhost:5173 through the SSH tunnel.'
    exit 0
  fi
  sleep 1
done
echo 'Startup check failed. Run sudo journalctl -u traini -n 40 --no-pager' >&2
exit 1
