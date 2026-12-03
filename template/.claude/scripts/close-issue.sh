#!/usr/bin/env bash
# close-issue.sh <issue-number> <landing-sha> [--after-push] [--dry-run]
#
# The one close sweep for an issue whose work has landed (workflow.md §5):
# comment the landing, close sub-issues whose checklist is fully ticked,
# close the issue once every sub-issue is closed and its own boxes are
# ticked, move each closed one to Done, release the claim, then list the
# parents and epics now left with no open children.
#
# Issues carrying CLOSE_AFTER_PUSH_LABEL (.claude/project.env; empty by
# default, so none) are only commented on (and their claim released) unless
# --after-push is given: they close once the default branch is pushed.
#
# The logic lives in close-issue.mjs (Node, because the GitHub answers are
# JSON and jq is not installed). Tests: node --test .claude/scripts/close-issue.test.mjs
set -euo pipefail
exec node "$(dirname "$0")/close-issue.mjs" "$@"
