#!/usr/bin/env bash
set -euo pipefail

export TMPDIR="${XDG_RUNTIME_DIR:-/tmp}/app/${FLATPAK_ID:-io.github.whatsapp-linux}"
mkdir -p "$TMPDIR"

exec zypak-wrapper /app/main/node_modules/electron/dist/electron /app/main "$@"
