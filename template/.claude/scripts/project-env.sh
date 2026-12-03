# shellcheck shell=bash
# Sourced by the board scripts: loads .claude/project.env (repo, owner, board
# and field ids, branch and closing settings). The values below are the
# fallback when the file is missing, so a script never breaks on a lost config
# file. Keep them equal to the file. /init-project fills the {{...}} values.
REPO={{REPO_OWNER}}/{{REPO_NAME}}
OWNER={{REPO_OWNER}}
REPO_NAME={{REPO_NAME}}
PROJECT_NUMBER={{PROJECT_NUMBER}}
PROJECT_ID={{PROJECT_ID}}
STATUS_FIELD_ID={{STATUS_FIELD_ID}}
STATUS_BACKLOG={{STATUS_BACKLOG_ID}}
STATUS_READY={{STATUS_READY_ID}}
STATUS_IN_PROGRESS={{STATUS_IN_PROGRESS_ID}}
STATUS_IN_REVIEW={{STATUS_IN_REVIEW_ID}}
STATUS_DONE={{STATUS_DONE_ID}}
PHASE_FIELD_ID={{PHASE_FIELD_ID}}
PRIORITY_FIELD_ID={{PRIORITY_FIELD_ID}}
PRIORITY_LOW={{PRIORITY_LOW_ID}}
PRIORITY_MEDIUM={{PRIORITY_MEDIUM_ID}}
PRIORITY_HIGH={{PRIORITY_HIGH_ID}}
PRIORITY_CRITICAL={{PRIORITY_CRITICAL_ID}}
CLOSE_AFTER_PUSH_LABEL=
PROTECTED_BRANCHES=main,master
RELEASE_BRANCHES=
_PROJECT_ENV="$(dirname "${BASH_SOURCE[0]}")/../project.env"
# shellcheck disable=SC1090
if [ -f "$_PROJECT_ENV" ]; then . "$_PROJECT_ENV"; fi
unset _PROJECT_ENV
