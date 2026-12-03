---
description: Commit this session's work - "commit", "commit this", "commit what we have", "save this as a commit". Comments progress on the issue; closes it only on the default branch
---

> Repo and board values (`$REPO`, `$OWNER`, `$REPO_NAME`, `$PROJECT_NUMBER`) come from `.claude/project.env`: start each shell call that uses them with `. .claude/project.env &&`.

Create a new commit for all of our uncommitted changes during our current session. Only commit what we have worked on as there could be other files others have worked on.
run git status && git diff HEAD && git status --porcelain to see what files are uncommitted
add the untracked and changed files

## Pre-Commit: Placeholder Scan

After staging, run the deterministic scan (detects TODO/FIXME markers, empty function bodies, empty catch blocks, and `.only`/`.skip` in test files — see workflow.md § Hook Layer):

```bash
./.claude/hooks/pre-commit-scan.sh
```

If it prints findings:

- Relay them to the user with file and line numbers
- **Warn the user** but do NOT block the commit
- Ask: "Found [N] placeholder(s). Proceed with commit anyway?"
- If the user says yes, continue. If no, stop so they can fix.

If it prints nothing, proceed silently.

## Commit

Add an atomic commit message with an appropriate message

add a tag such as "feat", "fix", "docs", etc. that reflects our work

### AI Context Tracking

After staging files, check if any AI context assets were modified:

```bash
git diff --cached --name-only | grep -E '^(CLAUDE\.md|\.claude/rules/|\.claude/commands/|\.claude/docs/|\.claude/skills/|\.claude/workflow\.md)' || true
```

If any AI context files are in the staged diff, append a `Context:` section to the commit body. This section describes what changed in the AI layer and why, so future sessions using `git log` can trace the evolution of rules, commands, and conventions.

Format:

```
<type>(<scope>): <subject>

<body describing code changes>

Context:
- Updated .claude/rules/server-actions.md with archive action pattern
- Added deviation rule to .claude/commands/execute.md
- Expanded CLAUDE.md Issue Tracking section with project board field rules

Closes #123
```

Rules for the Context section:

- Describe **what changed and why**, not just file paths
- One bullet per file or logical change
- Keep descriptions concise (one line each)
- If only AI context files changed (no code), the commit tag should be `docs` or `chore`
- If no AI context files are in the diff, omit the Context section entirely

## Post-Commit: Update GitHub Issues

After committing, check if the work relates to any open GitHub issue.

**The closing rule (workflow.md §5):** an issue closes when its work lands on
the local default branch. Issues carrying the close-after-push label
(`CLOSE_AFTER_PUSH_LABEL` in `.claude/project.env`, empty by default) stay
open until the default branch is pushed. The close itself is always
`.claude/scripts/close-issue.sh`; this command only decides whether to call
it.

**The closing gate: are we on the default branch?**

```bash
DEFAULT_BRANCH=$(git symbolic-ref --short refs/remotes/origin/HEAD 2>/dev/null | sed 's|^origin/||') \
  || DEFAULT_BRANCH=$(gh repo view --json defaultBranchRef --jq .defaultBranchRef.name)
CUR=$(git branch --show-current)
```

- **On the default branch** (`CUR` == `$DEFAULT_BRANCH`): the commit is the
  landing. Run the close-out (step 3 below).
- **On any other branch** (or detached HEAD, where `CUR` is empty): comment
  progress and tick criteria, but do **not** run the close-out. End the
  report with: "On branch `<CUR>`: issue #<N> stays open until this lands on
  `<default>`. Ship it with `/ship`, `/merge` or `/pr`."
- **Escape hatch:** `/commit --close` runs the close-out anyway (an explicit
  override for work that will never go through a ship step).

Then:

1. Find the issue: `gh issue list --repo "$REPO" --state open --json number,title,labels --limit 50`. If the commit relates to none, stop here.
2. **Every commit, gate or no gate:**
   - Off the default branch, comment progress: `gh issue comment <NUMBER> --repo "$REPO" --body "Progress: <commit-hash> - <what was done>"`
   - Tick the acceptance criteria the commit now meets (edit the issue body).
   - **Task sub-issues:** if the commit completes plan tasks mapped to
     sub-issues (the plan's `## TASK SUB-ISSUES` table), comment the hash on
     each and tick its criteria. The close-out only closes sub-issues whose
     boxes are all ticked, so criteria nobody ticks never close.
3. **Close-out (on the default branch, or `--close`):**
   ```bash
   ./.claude/scripts/close-issue.sh <NUMBER> <commit-hash>
   ```
   It comments the landing, closes sub-issues whose checklist is fully ticked
   (never a `type:ops` one with unticked or no boxes), closes the issue once
   every sub-issue is closed and its own boxes are ticked, moves each closed
   one to Done, releases the claim, and lists the parents and epics now left
   with no open children. An issue with the close-after-push label is only
   commented on and left open. Relay what it prints under "Left open".
4. **Parents it lists:** show the user each one's title and unticked
   Definition of Done lines, tick what is verifiably met, and offer to close
   it. Close only on a yes, then `./.claude/scripts/move-issue.sh <N> Done`.
   A parent the user keeps open gets a one-line comment saying what is left.
