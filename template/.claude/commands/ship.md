---
description: Ship the current work to the local default branch in one go - "ship it", "commit and merge", "commit, merge and clean up", "anything left?". Commit, land, run the project's post-merge steps, clean up, then say what is where. Never pushes
argument-hint: "[--keep]"
disable-model-invocation: true
---

# Ship: Commit, Land and Tidy, Up to the Local Default Branch

> Repo and board values (`$REPO`, `$OWNER`, `$REPO_NAME`, `$PROJECT_NUMBER`) come from `.claude/project.env`: start each shell call that uses them with `. .claude/project.env &&`.

The chain most branches end with, typed by hand as "commit and merge", "clean
up the worktree", "anything left?". `/ship` runs it as one command and ends
with a short report of where things are.

It **stops at the local default branch**. Nothing is pushed: the user pushes
when ready, as with `/merge`.

It reuses the existing commands instead of repeating them: read the named
command file and follow the named steps. Where this file says something
different, this file wins.

`--keep` keeps the worktree and branch after landing (Step 5).

## Step 1: Look before acting

Run these and keep the answers. Nothing changes yet.

```bash
DEFAULT_BRANCH=$(git symbolic-ref --short refs/remotes/origin/HEAD 2>/dev/null | sed 's|^origin/||') \
  || DEFAULT_BRANCH=$(gh repo view --json defaultBranchRef --jq .defaultBranchRef.name)
git rev-parse --show-toplevel                      # where we are
git branch --show-current                          # empty = detached
git status --porcelain                             # uncommitted work here
git worktree list
MAIN_CHECKOUT="$(git worktree list --porcelain | head -1 | sed 's/^worktree //')"
git -C "$MAIN_CHECKOUT" status --porcelain --untracked-files=no
git fetch -q origin
git rev-list --first-parent --count "origin/$DEFAULT_BRANCH..$DEFAULT_BRANCH"   # local ahead of the remote
```

Stop and ask the user when:
- HEAD is detached.
- The main checkout has uncommitted changes to tracked files, or is not on
  the default branch (someone is mid-work or mid-merge there).
- This is the main checkout on the default branch with nothing uncommitted:
  there is nothing to ship from here. Skip to Step 6 and report.

## Step 2: Commit what is here

If `git status --porcelain` shows changes, commit them by following
`.claude/commands/commit.md` (placeholder scan, staging only this session's
files, message with a `Context:` section when AI context files changed).
Two differences:
- Do not close issues in this step. On a branch the closing gate keeps them
  open anyway; on the default branch, issues are closed in Step 3's close-out
  instead.
- When unsure whether a changed file belongs to this session's work, list it
  and ask before staging it.

The git guard (`.claude/hooks/git-guard.py`) blocks a commit that carries a
secret. If it fires, stop and show the user its message; never work around it.

## Step 3: Land on the local default branch

**On a branch** (a worktree, usually): follow `.claude/commands/merge.md`
Steps 1 to 6: preconditions, branch-protection guard, leave the worktree,
safety checks, `git merge --no-ff`, issue close-out. On a merge conflict,
stop and hand it to the user; never auto-resolve.

**On the default branch** (the commit in Step 2 went straight there):
nothing to merge. Do merge.md Step 6 (issue close-out) for the issues the
commit implements.

The close-out is `.claude/scripts/close-issue.sh <N> <landing-sha>`, the
same script `/merge` and `/commit` use (workflow.md §5, the closing rule). An
issue with the close-after-push label (`CLOSE_AFTER_PUSH_LABEL` in
`.claude/project.env`) is **not** closed here: the script comments that it
landed and leaves it open (tick its criteria first). It closes after the
push.

## Step 4: The project's post-merge steps (optional)

Some projects need a step after landing, before the work can be tested
locally: regenerate code, push a schema to a shared dev backend, rebuild a
local index. If the project's `CLAUDE.md` names post-merge steps for `/ship`,
run them now from the main checkout, at the local default branch, after any
check they name (a typecheck, a dry run). A failed step stops here: report
it, do not retry blindly. When the project names none, skip this step and
say "none" in the report.

## Step 5: Tidy up

Unless `--keep` was given, remove the worktree and branch that were just
landed, worktree first:

```bash
git worktree remove .claude/worktrees/<name>
git branch -d <branch>
```

`git branch -d` refuses a branch that is not merged; that refusal is correct,
so report it instead of using `-D`. If `git worktree remove` refuses (files
left in it), show what is there and ask.

Then list, without touching them, other local branches already merged into
the default branch:

```bash
git branch --merged "$DEFAULT_BRANCH" | grep -vE "^\*|^\+|^ *(main|master|$DEFAULT_BRANCH)$"
```

Also leave out any branch named in `RELEASE_BRANCHES` in
`.claude/project.env`. If there are any, ask once: "N other branches are
already merged. Delete them? (yes/no)". Delete only on a yes, with
`git branch -d`.

## Step 6: Report

Short and plain, in this shape:

```
Shipped to local <default>: <what, one line per landed branch or commit>
Issues closed: #N title (or: none). Left open for after the push: #N title
Post-merge steps: <what ran> / none / failed: <why>
Cleaned up: <worktree and branch>, <N> merged branches
Where things are:
  local <default>   <N> commits ahead of the remote (push when ready)
Still open here: <other worktrees with uncommitted or unmerged work, one line each, or "nothing">
```

The counts:

```bash
git rev-list --first-parent --count "origin/$DEFAULT_BRANCH..$DEFAULT_BRANCH"
for w in $(git worktree list --porcelain | sed -n 's/^worktree //p' | tail -n +2); do
  echo "$w: $(git -C "$w" status --porcelain | wc -l) uncommitted, $(git -C "$w" rev-list --count "$DEFAULT_BRANCH..HEAD" 2>/dev/null) commits not in $DEFAULT_BRANCH"
done
```

Leave out worktrees with nothing uncommitted and nothing unmerged. If the
project deploys from other branches (a release branch), the project's
`CLAUDE.md` may add a line for each; report it the same way.

When issues were left open for the close-after-push label, end with the
command to run once the push has gone through:
`./.claude/scripts/close-issue.sh <N> "$(git rev-parse origin/$DEFAULT_BRANCH)" --after-push`.

## What this command does not do

- It does not push, deploy or release.
- It does not force anything: no `--force`, no `branch -D`, no conflict
  resolution, no history rewriting.
- It does not touch worktrees other than the one it landed, apart from
  reading their state for the report.
- It does not run when the user has not typed it. It is manual only.
