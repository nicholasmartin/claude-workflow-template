#!/usr/bin/env bash
# main-push-guard.sh [branch]
# The branch-protection guard used by /merge and /ship (workflow.md §5), and
# worth running before any direct push of the default branch.
# Exit 0 = a direct push to the branch will be accepted for the current user;
# exit 1 = it will not (or we cannot tell), so land work via /pr instead.
#
# Rules:
# - Not protected at all (`branches/<b> .protected` false): OK.
# - Classic branch protection present: STOP (this repo would be PR-only).
# - Protected only by rulesets that the current user can ALWAYS bypass
#   (`current_user_can_bypass == "always"`, e.g. a CI ruleset with an admin
#   bypass): OK. Those rulesets bind apps and bots, not the repo admin who
#   lands and pushes.
# - Any API failure: STOP (fail-safe, a push we cannot verify is the risky path).
set -uo pipefail
. "$(dirname "$0")/project-env.sh"  # REPO, OWNER, PROJECT_NUMBER, board and field ids

BRANCH="${1:-$(git symbolic-ref --short refs/remotes/origin/HEAD 2>/dev/null | sed 's|^origin/||')}"
BRANCH="${BRANCH:-main}"

stop() { echo "PROTECTED: $1" >&2; exit 1; }

PROTECTED=$(gh api "repos/$REPO/branches/$BRANCH" --jq .protected 2>/dev/null) || stop "cannot read branch $BRANCH"
[ "$PROTECTED" = "false" ] && { echo "OK: $BRANCH is not protected"; exit 0; }

# Classic protection: 404 "Branch not protected" means none. Anything else
# (a protection object, or 403 for a non-admin) stops.
CLASSIC=$(gh api "repos/$REPO/branches/$BRANCH/protection" 2>&1)
if ! printf '%s' "$CLASSIC" | grep -q "Branch not protected"; then
  stop "classic branch protection on $BRANCH (or it cannot be read)"
fi

IDS=$(gh api "repos/$REPO/rules/branches/$BRANCH" --jq '[.[].ruleset_id] | unique | .[]' 2>/dev/null) || stop "cannot read rulesets for $BRANCH"
[ -z "$IDS" ] && stop "$BRANCH reports protected but no ruleset or classic protection found"

for ID in $IDS; do
  BYPASS=$(gh api "repos/$REPO/rulesets/$ID" --jq .current_user_can_bypass 2>/dev/null) || stop "cannot read ruleset $ID"
  [ "$BYPASS" = "always" ] || stop "ruleset $ID on $BRANCH is not always bypassable by you ($BYPASS)"
done

echo "OK: $BRANCH is protected only by rulesets you always bypass ($(echo $IDS | tr ' ' ','))"
exit 0
