#!/usr/bin/env bash
# Dump the full work-tracking state as one JSON blob:
#   { "issues": [...open...], "closed": [...recent...], "board": {...} }
# Used by /continue and /status via inline bash so the data is in context before the
# agent starts analyzing.
#
# board-state.sh --summary prints a short text view instead: status counts,
# then every item In Progress, In Review or Ready with its priority and claim.
# The full dump carries every issue body (it grows large on a busy board);
# the summary is a few KB. Used by /prime.
set -euo pipefail
. "$(dirname "$0")/project-env.sh"  # REPO, OWNER, PROJECT_NUMBER, board and field ids

if [ "${1:-}" = "--summary" ]; then
  gh project item-list "$PROJECT_NUMBER" --owner @me --format json --limit 1000 | node -e '
    let s = "";
    process.stdin.on("data", (d) => (s += d)).on("end", () => {
      const items = JSON.parse(s).items.filter((i) => i.content && i.content.number);
      const count = {};
      for (const i of items) count[i.status || "(none)"] = (count[i.status || "(none)"] || 0) + 1;
      console.log("Board: " + Object.entries(count).map(([k, v]) => k + " " + v).join(", "));
      for (const st of ["In Progress", "In Review", "Ready"]) {
        const rows = items.filter((i) => i.status === st).sort((a, b) => a.content.number - b.content.number);
        if (!rows.length) continue;
        console.log("");
        console.log(st + ":");
        for (const i of rows) {
          const claim = (i.labels || []).find((l) => l.startsWith("worktree:"));
          console.log("  #" + i.content.number + " " + i.title + " [" + (i.priority || "no priority") + "]" + (claim ? " " + claim : ""));
        }
      }
    });'
  exit 0
fi

ISSUES="$(gh issue list --repo "$REPO" --state open --json number,title,labels,state --limit 50)"
CLOSED="$(gh issue list --repo "$REPO" --state closed --json number,title,closedAt --limit 10)"
BOARD="$(gh project item-list "$PROJECT_NUMBER" --owner @me --format json --limit 1000)"

printf '{"issues":%s,"closed":%s,"board":%s}\n' "$ISSUES" "$CLOSED" "$BOARD"
