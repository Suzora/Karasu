#!/usr/bin/env bash
# Runs one command from the repo root inside Ubuntu 24.04, whose WebKitGTK still gets fixes; the AppImage is packed there.
set -euo pipefail

KARASU_UBUNTU=2404 exec "$(dirname "${BASH_SOURCE[0]}")/ubuntu-2204.sh" "$@"
