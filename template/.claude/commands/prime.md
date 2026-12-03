---
description: Load project context at the start of a session - "prime", "get up to speed", "load the project", "orient yourself". Reads CLAUDE.md, recent history, branch, worktrees and board; read-only
---

# Prime: Load Project Context

## Objective

Get oriented fast, without flooding the context. Read the rules that apply in
every session, see what is happening right now, and know where to look for
the rest. **This command is read-only: it never writes, commits, moves a board
item or claims an issue.**

It deliberately does not list every tracked file or read every PRD and doc.
On a real project those cost tens of thousands of tokens and are partly
stale. Read them only when a task needs them.

## Process

### 1. Read the rules

- `CLAUDE.md` at the repo root (already loaded in most sessions; skim it again
  if not). It holds the layout, commands and project-wide rules.
- `.claude/rules/*.md` load by themselves when you touch matching files. Do not
  read them all now. List them so you know what exists:
  !`ls .claude/rules 2>/dev/null || echo "no path-scoped rules"`
- `.claude/docs/` holds reference docs with scout-friendly headers. List them;
  read a header only when a task touches its topic:
  !`ls .claude/docs 2>/dev/null || echo "no reference docs"`

### 2. Current state (auto-gathered, read-only)

Branch, working tree and worktrees:
!`git branch --show-current; git status --short | head -20; git worktree list`

Recent history on this branch:
!`git log --oneline -15`

What waits for a push:
!`D=$(git symbolic-ref --short refs/remotes/origin/HEAD 2>/dev/null | sed 's|^origin/||'); echo "local ${D:-default} ahead of the remote: $(git rev-list --first-parent --count "origin/${D:-main}..${D:-main}" 2>/dev/null || echo n/a)"`

Board (short view: counts, then In Progress, In Review and Ready with
priority and claim):
!`./.claude/scripts/board-state.sh --summary`

### 3. Know where to look (read on demand, not now)

| Need | Read |
|---|---|
| One area's conventions | the matching `.claude/rules/<area>.md` |
| Product requirements | `.claude/PRD*.md`, only if a task needs them |
| Active plans | `.agents/plans/` |
| Board, commands, hooks, closing rule | `.claude/workflow.md` |
| Reference docs | `.claude/docs/` (headers first) |
| What shipped and why | `git log` and the issue |

For a file search, use `git ls-files <dir>` or Grep on the folder you need,
never a whole-repo listing.

## Output Report

Short and scannable, bullets only:

- **Where we are:** branch, worktree, uncommitted files (if any)
- **Recent focus:** what the last commits were about, in one or two lines
- **Waiting:** local commits not yet pushed
- **Board:** what is In Progress and In Review, and anything claimed by
  another worktree
- **Rules to keep in mind:** the two or three CLAUDE.md rules most likely to
  matter for the work in front of us
- **Next:** ask what to work on. For a full resume with suggested next tasks,
  that is `/continue`.

Do not write any file.
