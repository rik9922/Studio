#!/usr/bin/env bash

# Ralph Loop Stop Hook for Antigravity
# Intercepts loop stop when .ralph/loop-state.local.md is active and feeds
# the prompt back until completion promise or max_iterations is reached.
# Always writes pure valid JSON on stdout; diagnostics go strictly to stderr.

set -euo pipefail

allow_stop() {
  printf '{}\n'
  exit 0
}

HOOK_INPUT="$(cat || true)"

CWD="$(printf '%s' "$HOOK_INPUT" | jq -r '.cwd // ""' 2>/dev/null || true)"
if [[ -z "$CWD" ]]; then
  CWD="$(pwd)"
fi

RALPH_STATE_FILE="$CWD/.ralph/loop-state.local.md"
if [[ ! -f "$RALPH_STATE_FILE" ]]; then
  allow_stop
fi

TERMINATION_REASON="$(printf '%s' "$HOOK_INPUT" | jq -r '.terminationReason // ""' 2>/dev/null || true)"
case "$TERMINATION_REASON" in
  USER_CANCELED|ERROR|MAX_TOKEN_BUDGET_EXCEEDED|TERMINAL_CUSTOM_HOOK)
    allow_stop
    ;;
esac

FRONTMATTER="$(awk '/^---$/{i++; next} i==1{print} i>=2{exit}' "$RALPH_STATE_FILE")"

extract_field() {
  local key="$1"
  printf '%s\n' "$FRONTMATTER" \
    | { grep -E "^${key}:" || true; } \
    | head -n 1 \
    | sed -E "s/^${key}:[[:space:]]*//" \
    | sed -E 's/^"(.*)"$/\1/; s/^'\''(.*)'\''$/\1/'
}

ITERATION="$(extract_field "iteration")"
MAX_ITERATIONS="$(extract_field "max_iterations")"
COMPLETION_PROMISE="$(extract_field "completion_promise")"
STATE_CONVERSATION_ID="$(extract_field "conversation_id")"

HOOK_CONVERSATION_ID="$(printf '%s' "$HOOK_INPUT" | jq -r '.conversationId // ""' 2>/dev/null || true)"
if [[ -n "$STATE_CONVERSATION_ID" && "$STATE_CONVERSATION_ID" != "null" && -n "$HOOK_CONVERSATION_ID" && "$STATE_CONVERSATION_ID" != "$HOOK_CONVERSATION_ID" ]]; then
  allow_stop
fi

if [[ ! "$ITERATION" =~ ^[0-9]+$ ]] || [[ ! "$MAX_ITERATIONS" =~ ^[0-9]+$ ]]; then
  echo "Warning: Ralph loop state file corrupted (iteration='$ITERATION', max_iterations='$MAX_ITERATIONS'). Stopping." >&2
  rm -f "$RALPH_STATE_FILE"
  allow_stop
fi

if [[ "$MAX_ITERATIONS" -gt 0 ]] && [[ "$ITERATION" -ge "$MAX_ITERATIONS" ]]; then
  echo "Ralph loop reached max iterations ($MAX_ITERATIONS). Stopping." >&2
  rm -f "$RALPH_STATE_FILE"
  allow_stop
fi

TRANSCRIPT_PATH="$(printf '%s' "$HOOK_INPUT" | jq -r '.transcriptPath // ""' 2>/dev/null || true)"
if [[ -n "$COMPLETION_PROMISE" && "$COMPLETION_PROMISE" != "null" && -n "$TRANSCRIPT_PATH" && -f "$TRANSCRIPT_PATH" ]]; then
  LAST_CONTENT="$(jq -rs '[.[] | select(.type == "PLANNER_RESPONSE" and (.content | type == "string"))] | last | .content // ""' "$TRANSCRIPT_PATH" 2>/dev/null || true)"
  if [[ -n "$LAST_CONTENT" ]]; then
    PROMISE_MATCHED="$(
      EXPECTED_PROMISE="$COMPLETION_PROMISE" LAST_CONTENT="$LAST_CONTENT" /usr/bin/python3 - <<'PY'
import os, re
content = os.environ.get("LAST_CONTENT", "")
expected = " ".join(os.environ.get("EXPECTED_PROMISE", "").split())
matches = re.findall(r"<promise>(.*?)</promise>", content, flags=re.DOTALL)
if matches and " ".join(matches[-1].split()) == expected:
    print("yes")
else:
    print("no")
PY
    )"
    if [[ "$PROMISE_MATCHED" == "yes" ]]; then
      echo "Ralph loop detected completion promise <promise>${COMPLETION_PROMISE}</promise>. Stopping." >&2
      rm -f "$RALPH_STATE_FILE"
      allow_stop
    fi
  fi
fi

NEXT_ITERATION=$((ITERATION + 1))

TMP_FILE="$(mktemp "${RALPH_STATE_FILE}.XXXXXX")"
awk -v next_iter="$NEXT_ITERATION" '
  BEGIN { in_fm = 0; updated = 0 }
  /^---$/ { in_fm++; print; next }
  in_fm == 1 && !updated && /^iteration:/ {
    print "iteration: " next_iter
    updated = 1
    next
  }
  { print }
' "$RALPH_STATE_FILE" > "$TMP_FILE"
mv "$TMP_FILE" "$RALPH_STATE_FILE"

PROMPT_BODY="$(awk '/^---$/{i++; next} i>=2' "$RALPH_STATE_FILE")"

if [[ "$MAX_ITERATIONS" -gt 0 ]]; then
  ITER_LABEL="Iteration ${NEXT_ITERATION}/${MAX_ITERATIONS}"
else
  ITER_LABEL="Iteration ${NEXT_ITERATION}"
fi

if [[ -n "$COMPLETION_PROMISE" && "$COMPLETION_PROMISE" != "null" ]]; then
  PROMISE_NOTE="Only output <promise>${COMPLETION_PROMISE}</promise> once all requirements and verification checks genuinely pass."
else
  PROMISE_NOTE="Continue iterating until the task is complete and verified."
fi

REASON="[Ralph Loop - ${ITER_LABEL}]
${PROMISE_NOTE}

Original task prompt:
${PROMPT_BODY}"

jq -n --arg reason "$REASON" '{"decision":"continue","reason":$reason}'
exit 0
