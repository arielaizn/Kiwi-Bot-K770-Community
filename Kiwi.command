#!/bin/zsh
set -eu
cd "${0:A:h}"
export PATH="$HOME/.local/bin:/opt/homebrew/bin:/usr/local/bin:$PATH"
test -d node_modules || npm ci --omit=dev
npm run setup
port=$(sed -n 's/^PORT=//p' .env)
url=http://127.0.0.1:${port:-7700}
if ! curl -fsS "$url/healthz" >/dev/null 2>&1; then
  npm start &
  for n in {1..30}; do curl -fsS "$url/healthz" >/dev/null 2>&1 && break; sleep 1; done
fi
curl -fsS "$url/kiwi.png" | cmp -s - public/kiwi.png || exit 1
open "$url"
wait
