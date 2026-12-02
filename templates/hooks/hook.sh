#!/bin/sh
# Single hook entry point. Path normalization and fail-closed handling live here,
# so the settings command stays a bare call with no arguments.
dir=$(cd "$(dirname "$0")" && pwd)
guard="$dir/lib/guard.mjs"
raw=$(cat)

# Native path first (Git Bash, Linux node).
out=$(printf '%s' "$raw" | node "$guard" 2>/dev/null) && { printf '%s' "$out"; exit 0; }

# WSL shell driving a Windows node: the same file needs its Windows path.
if command -v wslpath >/dev/null 2>&1; then
  out=$(printf '%s' "$raw" | node "$(wslpath -w "$guard")" 2>/dev/null) && { printf '%s' "$out"; exit 0; }
fi

# The guard could not run at all. A tool call is blocked instead of passing unchecked.
case "$raw" in
  *'"hook_event_name":"PreToolUse"'*|*'"hook_event_name": "PreToolUse"'*)
    printf '%s' '{"hookSpecificOutput":{"hookEventName":"PreToolUse","permissionDecision":"deny","permissionDecisionReason":"hook launcher could not run node on hooks/lib/guard.mjs. The call is blocked until the hook is repaired."}}'
    ;;
esac
exit 0
