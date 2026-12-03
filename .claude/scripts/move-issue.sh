#!/usr/bin/env bash
# move-issue.sh <issue-number> <status>
# Moves a board item to a Status column. Replaces the three-step
# item-ID / field-ID / option-ID choreography with one call.
set -euo pipefail
. "$(dirname "$0")/project-env.sh"  # REPO, OWNER, PROJECT_NUMBER, board and field ids

usage() {
  echo "usage: move-issue.sh <issue-number> <Backlog|Ready|\"In Progress\"|\"In Review\"|Done>" >&2
  exit 1
}
[ $# -eq 2 ] || usage
NUM="$1"

case "$(printf '%s' "$2" | tr '[:upper:]' '[:lower:]')" in
  backlog)       OPT="$STATUS_BACKLOG" ;;
  ready)         OPT="$STATUS_READY" ;;
  "in progress") OPT="$STATUS_IN_PROGRESS" ;;
  "in review")   OPT="$STATUS_IN_REVIEW" ;;
  done)          OPT="$STATUS_DONE" ;;
  *) usage ;;
esac

# Look up this one issue's board item, not the whole board: `gh project
# item-list` pulls every item with every field value, and a run of moves
# trips GitHub's secondary (burst) rate limit. Its --limit also silently
# missed items once the board outgrew it.
ITEM_ID="$(gh api graphql \
  -f query='query($n: Int!, $owner: String!, $name: String!) { repository(owner: $owner, name: $name) {
    issue(number: $n) { projectItems(first: 20) { nodes { id project { id } } } } } }' \
  -F n="$NUM" -f owner="$OWNER" -f name="$REPO_NAME" \
  --jq ".data.repository.issue.projectItems.nodes[] | select(.project.id == \"$PROJECT_ID\") | .id")" \
  || { echo "error: could not look up issue #$NUM (see the gh error above)" >&2; exit 1; }
if [ -z "$ITEM_ID" ]; then
  echo "error: issue #$NUM is not on project board #$PROJECT_NUMBER" >&2
  exit 1
fi

gh project item-edit --project-id "$PROJECT_ID" --id "$ITEM_ID" \
  --field-id "$STATUS_FIELD_ID" --single-select-option-id "$OPT" >/dev/null
echo "issue #$NUM -> $2"
