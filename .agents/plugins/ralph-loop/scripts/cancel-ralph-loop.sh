#!/usr/bin/env bash

# Cancel script for Antigravity Ralph Loop

set -euo pipefail

CWD="$(pwd)"

while [[ $# -gt 0 ]]; do
  case "$1" in
    --cwd)
      if [[ -z "${2:-}" ]]; then
        echo "Error: --cwd requires a directory path" >&2
        exit 1
      fi
      CWD="$2"
      shift 2
      ;;
    -h|--help)
      echo "Usage: cancel-ralph-loop.sh [--cwd <dir>]"
      exit 0
      ;;
    *)
      echo "Error: Unknown argument: $1" >&2
      exit 1
      ;;
  esac
done

STATE_FILE="$CWD/.ralph/loop-state.local.md"
if [[ ! -f "$STATE_FILE" ]]; then
  echo "No active Ralph loop found in $CWD."
  exit 0
fi

ITERATION="$(awk '/^---$/{i++; next} i==1{print} i>=2{exit}' "$STATE_FILE" | { grep -E '^iteration:' || true; } | head -n 1 | sed -E 's/^iteration:[[:space:]]*//')"
rm -f "$STATE_FILE"

if [[ -n "$ITERATION" ]]; then
  echo "Cancelled active Ralph loop (stopped at iteration ${ITERATION})."
else
  echo "Cancelled active Ralph loop."
fi
