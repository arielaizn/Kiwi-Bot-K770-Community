#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"
umask 077
docker compose version >/dev/null
if [ ! -f .env ]; then
  command -v openssl >/dev/null
  key=$(openssl rand -hex 32)
  sed "s/^ADMIN_TOKEN=.*/ADMIN_TOKEN=$key/" .env.example > .env
fi
chmod 600 .env
grep -Eq '^ADMIN_TOKEN=.{32,}$' .env || { echo 'Set ADMIN_TOKEN in .env'; exit 1; }
docker compose config --quiet
docker compose up -d --build --wait
echo "Kiwi is listening on loopback port 7700."
echo "From your laptop: ssh -N -L 7700:127.0.0.1:7700 USER@VPS"
echo "Then open http://127.0.0.1:7700/ and use the ADMIN_TOKEN from .env"
