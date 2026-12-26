#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
# Application-only authentication; credentials never printed or written to .env.
export AETHER_ACCESS_TOKEN="$(secret-tool lookup service aether-deck-access account "$USER")"
if [[ -z "$AETHER_ACCESS_TOKEN" ]]; then
  echo 'Aether access code not available in the unlocked keyring' >&2
  exit 1
fi
export NVIDIA_API_KEY="$(secret-tool lookup service nvidia account "$USER" || true)"
export GROQ_API_KEY="$(secret-tool lookup service groq account "$USER" || true)"
export NODE_ENV=production HOST=127.0.0.1 PORT=8769 AETHER_LOCAL_LLAMA=1 AETHER_ENABLE_PYTHON_SANDBOX=1
export AETHER_ENABLE_SCHEDULER=1 AETHER_SCHEDULER_FILE="${XDG_STATE_HOME:-$HOME/.local/state}/aether-deck/scheduler.json"
exec "$HOME/.nvm/versions/node/v24.21.0/bin/node" server.js
