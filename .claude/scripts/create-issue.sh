#!/usr/bin/env bash
# create-issue.sh --title T --body-file F [--labels "a,b"]
#                 [--phase "Phase N"] [--priority P] [--status S] [--parent N]
#                 [--related N] [--force-new]
#
# Duplicate guard: before creating, board-drift.mjs compares the title with
# every open issue and every issue closed in the last 60 days. On a strong
# match it prints the candidates and exits 3 without creating anything.
# Then either update the existing issue, or rerun with --force-new (the work
# is genuinely new) and usually --related N (adds "Related: #N" to the body).
# If the check itself fails (gh outage), it warns and creates anyway.
#
# The canonical issue-creation path (workflow.md §6): creates the issue,
# applies labels, adds it to the project board, sets Status/Priority/Phase
# fields, and optionally links it as a sub-issue of a parent epic.
# Prints: "<number> <url>"
#
# Status/Priority option IDs come from .claude/project.env; Phase options are
# resolved by name at runtime (phases get added as projects grow).
set -euo pipefail
. "$(dirname "$0")/project-env.sh"  # REPO, OWNER, PROJECT_NUMBER, board and field ids

TITLE="" BODY_FILE="" LABELS="" PHASE="" PRIORITY="" STATUS="Backlog" PARENT="" RELATED="" FORCE_NEW=""
while [ $# -gt 0 ]; do
  case "$1" in
    --title)     TITLE="$2";     shift 2 ;;
    --body-file) BODY_FILE="$2"; shift 2 ;;
    --labels)    LABELS="$2";    shift 2 ;;
    --phase)     PHASE="$2";     shift 2 ;;
    --priority)  PRIORITY="$2";  shift 2 ;;
    --status)    STATUS="$2";    shift 2 ;;
    --parent)    PARENT="$2";    shift 2 ;;
    --related)   RELATED="$2";   shift 2 ;;
    --force-new) FORCE_NEW=1;    shift ;;
    *) echo "unknown argument: $1" >&2; exit 1 ;;
  esac
done
if [ -z "$TITLE" ] || [ -z "$BODY_FILE" ] || [ ! -f "$BODY_FILE" ]; then
  echo 'usage: create-issue.sh --title T --body-file F [--labels "a,b"] [--phase "Phase N"] [--priority P] [--status S] [--parent N] [--related N] [--force-new]' >&2
  exit 1
fi

status_opt() {
  case "$(printf '%s' "$1" | tr '[:upper:]' '[:lower:]')" in
    backlog)       echo "$STATUS_BACKLOG" ;;
    ready)         echo "$STATUS_READY" ;;
    "in progress") echo "$STATUS_IN_PROGRESS" ;;
    done)          echo "$STATUS_DONE" ;;
  esac
}
priority_opt() {
  case "$(printf '%s' "$1" | tr '[:upper:]' '[:lower:]')" in
    low)      echo "$PRIORITY_LOW" ;;
    medium)   echo "$PRIORITY_MEDIUM" ;;
    high)     echo "$PRIORITY_HIGH" ;;
    critical) echo "$PRIORITY_CRITICAL" ;;
  esac
}

# 0. Duplicate guard (workflow.md section 6)
if [ -z "$FORCE_NEW" ]; then
  set +e
  DUPES="$(node "$(dirname "$0")/board-drift.mjs" dupes --title "$TITLE" 2>&1)"
  RC=$?
  set -e
  if [ "$RC" -eq 3 ]; then
    echo "error: an issue with a very similar title already exists:" >&2
    echo "$DUPES" >&2
    echo "Update that issue instead, or rerun with --force-new (and --related N) if this is genuinely new work." >&2
    exit 3
  elif [ "$RC" -ne 0 ]; then
    echo "warning: duplicate check failed, creating anyway: $DUPES" >&2
  elif [ -n "$DUPES" ] && [ "$DUPES" != "No similar issues." ]; then
    echo "note: similar issues (not blocking):" >&2
    echo "$DUPES" >&2
  fi
fi

if [ -n "$RELATED" ]; then
  TMP_BODY="$(mktemp)"
  { cat "$BODY_FILE"; printf '\n\nRelated: #%s\n' "$RELATED"; } > "$TMP_BODY"
  BODY_FILE="$TMP_BODY"
fi

# 1. Create the issue (labels applied at creation)
URL="$(gh issue create --repo "$REPO" \
  --title "$TITLE" --body-file "$BODY_FILE" ${LABELS:+--label "$LABELS"})"
NUM="${URL##*/}"

# 2. Node ID + add to board
ISSUE_ID="$(gh api graphql -f query="query { repository(owner: \"$OWNER\", name: \"$REPO_NAME\") { issue(number: $NUM) { id } } }" \
  --jq '.data.repository.issue.id')"
# The board's "Auto-add" workflow may have added the issue already, in which
# case addProjectV2ItemById fails with "Content already exists in this
# project". That is a race, not an error: fall back to looking the item up.
ITEM_ID="$(gh api graphql -f query="mutation { addProjectV2ItemById(input: { projectId: \"$PROJECT_ID\", contentId: \"$ISSUE_ID\" }) { item { id } } }" \
  --jq '.data.addProjectV2ItemById.item.id' 2>/dev/null || true)"
if [ -z "$ITEM_ID" ]; then
  ITEM_ID="$(gh api graphql -f query="query { repository(owner: \"$OWNER\", name: \"$REPO_NAME\") { issue(number: $NUM) { projectItems(first: 10) { nodes { id project { id } } } } } }" \
    --jq ".data.repository.issue.projectItems.nodes[] | select(.project.id == \"$PROJECT_ID\") | .id")"
fi
if [ -z "$ITEM_ID" ]; then
  echo "error: could not add issue $NUM to the project board or find its existing item" >&2
  exit 1
fi

# 3. Build one mutation for all requested fields
MUTS=""
S_OPT="$(status_opt "$STATUS")"
[ -n "$S_OPT" ] && MUTS="$MUTS s: updateProjectV2ItemFieldValue(input: { projectId: \"$PROJECT_ID\", itemId: \"$ITEM_ID\", fieldId: \"$STATUS_FIELD_ID\", value: { singleSelectOptionId: \"$S_OPT\" } }) { projectV2Item { id } }"

if [ -n "$PRIORITY" ]; then
  P_OPT="$(priority_opt "$PRIORITY")"
  [ -n "$P_OPT" ] && MUTS="$MUTS p: updateProjectV2ItemFieldValue(input: { projectId: \"$PROJECT_ID\", itemId: \"$ITEM_ID\", fieldId: \"$PRIORITY_FIELD_ID\", value: { singleSelectOptionId: \"$P_OPT\" } }) { projectV2Item { id } }"
fi

if [ -n "$PHASE" ]; then
  PH_OPT="$(gh project field-list "$PROJECT_NUMBER" --owner @me --format json \
    --jq ".fields[] | select(.name == \"Phase\") | .options[] | select(.name == \"$PHASE\") | .id")"
  if [ -n "$PH_OPT" ]; then
    MUTS="$MUTS ph: updateProjectV2ItemFieldValue(input: { projectId: \"$PROJECT_ID\", itemId: \"$ITEM_ID\", fieldId: \"$PHASE_FIELD_ID\", value: { singleSelectOptionId: \"$PH_OPT\" } }) { projectV2Item { id } }"
  else
    echo "warning: Phase option \"$PHASE\" not found on the board — field not set" >&2
  fi
fi

[ -n "$MUTS" ] && gh api graphql -f query="mutation { $MUTS }" >/dev/null

# 4. Optional: link under a parent epic
if [ -n "$PARENT" ]; then
  PARENT_ID="$(gh api graphql -f query="query { repository(owner: \"$OWNER\", name: \"$REPO_NAME\") { issue(number: $PARENT) { id } } }" \
    --jq '.data.repository.issue.id')"
  gh api graphql -f query="mutation { addSubIssue(input: { issueId: \"$PARENT_ID\", subIssueId: \"$ISSUE_ID\" }) { issue { number } } }" >/dev/null
fi

echo "$NUM $URL"
