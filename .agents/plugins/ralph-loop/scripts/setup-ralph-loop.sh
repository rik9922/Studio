#!/usr/bin/env bash

# Setup script for Antigravity Ralph Loop
# Creates $CWD/.ralph/loop-state.local.md with YAML frontmatter and task prompt.

set -euo pipefail

MAX_ITERATIONS=15
COMPLETION_PROMISE="null"
CONVERSATION_ID=""
CWD="$(pwd)"
PROMPT_PARTS=()

usage() {
  cat <<'EOF'
Usage: setup-ralph-loop.sh <prompt...> [OPTIONS]

Options:
  --max-iterations <n>       Maximum iterations before auto-stop (default: 15, 0 = unlimited)
  --completion-promise <txt> Phrase inside <promise>...</promise> that ends the loop
  --conversation-id <id>     Bind loop to a specific Antigravity conversation ID
  --cwd <dir>                Workspace root directory (default: current directory)
  -h, --help                 Show this help message
EOF
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    -h|--help)
      usage
      exit 0
      ;;
    --max-iterations)
      if [[ -z "${2:-}" ]] || [[ ! "$2" =~ ^[0-9]+$ ]]; then
        echo "Error: --max-iterations requires a non-negative integer" >&2
        exit 1
      fi
      MAX_ITERATIONS="$2"
      shift 2
      ;;
    --completion-promise)
      if [[ -z "${2:-}" ]]; then
        echo "Error: --completion-promise requires a non-empty value" >&2
        exit 1
      fi
      COMPLETION_PROMISE="$2"
      shift 2
      ;;
    --conversation-id)
      if [[ -z "${2:-}" ]]; then
        echo "Error: --conversation-id requires a value" >&2
        exit 1
      fi
      CONVERSATION_ID="$2"
      shift 2
      ;;
    --cwd)
      if [[ -z "${2:-}" ]]; then
        echo "Error: --cwd requires a directory path" >&2
        exit 1
      fi
      CWD="$2"
      shift 2
      ;;
    *)
      PROMPT_PARTS+=("$1")
      shift
      ;;
  esac
done

PROMPT="${PROMPT_PARTS[*]:-}"
if [[ -z "$PROMPT" ]]; then
  echo "Error: No prompt provided." >&2
  usage >&2
  exit 1
fi

mkdir -p "$CWD/.ralph"
STATE_FILE="$CWD/.ralph/loop-state.local.md"
STARTED_AT="$(date -u +"%Y-%m-%dT%H:%M:%SZ")"

if [[ "$COMPLETION_PROMISE" == "null" ]]; then
  PROMISE_YAML="null"
else
  PROMISE_YAML="\"${COMPLETION_PROMISE//\"/\\\"}\""
fi

if [[ -n "$CONVERSATION_ID" ]]; then
  CONV_YAML="\"${CONVERSATION_ID//\"/\\\"}\""
else
  CONV_YAML="\"\""
fi

cat > "$STATE_FILE" <<EOF
---
active: true
iteration: 1
max_iterations: ${MAX_ITERATIONS}
completion_promise: ${PROMISE_YAML}
conversation_id: ${CONV_YAML}
started_at: "${STARTED_AT}"
---

${PROMPT}
EOF

echo "Ralph loop activated:"
echo "  State file:         $STATE_FILE"
echo "  Iteration:          1"
echo "  Max iterations:     $( [[ "$MAX_ITERATIONS" -eq 0 ]] && echo "unlimited" || echo "$MAX_ITERATIONS" )"
echo "  Completion promise: $( [[ "$COMPLETION_PROMISE" == "null" ]] && echo "none" || echo "<promise>${COMPLETION_PROMISE}</promise>" )"
if [[ -n "$CONVERSATION_ID" ]]; then
  echo "  Conversation ID:    $CONVERSATION_ID"
fi
