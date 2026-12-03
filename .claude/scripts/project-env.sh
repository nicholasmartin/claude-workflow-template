# shellcheck shell=bash
# Sourced by the board scripts: loads .claude/project.env (repo, owner, board
# and field ids, branch and closing settings). The values below are the
# fallback when the file is missing, so a script never breaks on a lost config
# file. Keep them equal to the file. /init-project fills the {{...}} values.
REPO=nicholasmartin/claude-workflow-template
OWNER=nicholasmartin
REPO_NAME=claude-workflow-template
PROJECT_NUMBER=18
PROJECT_ID=PVT_kwHOAC3aXM4BdVs6
STATUS_FIELD_ID=PVTSSF_lAHOAC3aXM4BdVs6zhX37pk
STATUS_BACKLOG=5bc12968
STATUS_READY=99ecc1d7
STATUS_IN_PROGRESS=0e4738bd
STATUS_IN_REVIEW=1faa23f0
STATUS_DONE=43f67a5a
PHASE_FIELD_ID=PVTSSF_lAHOAC3aXM4BdVs6zhX37r4
PRIORITY_FIELD_ID=PVTSSF_lAHOAC3aXM4BdVs6zhX37sw
PRIORITY_LOW=4d7f44bd
PRIORITY_MEDIUM=310a25b0
PRIORITY_HIGH=1f398a02
PRIORITY_CRITICAL=1620f2b7
CLOSE_AFTER_PUSH_LABEL=
PROTECTED_BRANCHES=main,master
RELEASE_BRANCHES=
_PROJECT_ENV="$(dirname "${BASH_SOURCE[0]}")/../project.env"
# shellcheck disable=SC1090
if [ -f "$_PROJECT_ENV" ]; then . "$_PROJECT_ENV"; fi
unset _PROJECT_ENV
