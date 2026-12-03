#!/usr/bin/env bash
# Dump the full work-tracking state as one JSON blob:
#   { "issues": [...open...], "closed": [...recent...], "board": {...} }
# Used by /continue and /status via inline bash so the data is in
# context before the agent starts analyzing.
set -euo pipefail

. "$(dirname "$0")/project-env.sh"  # REPO, OWNER, PROJECT_NUMBER, board and field ids

ISSUES="$(gh issue list --repo "$REPO" --state open --json number,title,labels,state --limit 50)"
CLOSED="$(gh issue list --repo "$REPO" --state closed --json number,title,closedAt --limit 10)"
BOARD="$(gh project item-list "$PROJECT_NUMBER" --owner @me --format json --limit 200)"

printf '{"issues":%s,"closed":%s,"board":%s}\n' "$ISSUES" "$CLOSED" "$BOARD"
