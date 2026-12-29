#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
if (( EUID == 0 )); then
  echo 'Run ./deploy/update.sh as your normal Pi user.' >&2
  exit 1
fi
git pull --ff-only
exec ./deploy/install.sh
