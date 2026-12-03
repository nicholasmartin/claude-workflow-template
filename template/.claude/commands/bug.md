---
description: Fix a reported bug, failing test first - "fix this bug", "this is broken", "it still doesn't work", "repro and fix issue N", "plan the bug fix first". Reads the issue and its comments
argument-hint: "[issue-number] [--plan]"
---

# Bug: Reproduce, Then Fix

> Repo and board values (`$REPO`, `$OWNER`, `$REPO_NAME`, `$PROJECT_NUMBER`) come from `.claude/project.env`: start each shell call that uses them with `. .claude/project.env &&`.

## Target

Issue: $ARGUMENTS

## Plan first (only when asked, or `--plan`)

Use this when the repro is unclear, the code area is unfamiliar, or the fix
should be reviewed before it is made. It writes a plan and stops: no board
writes, no claim, no code change.

1. Read the full report: `gh issue view <NUMBER> --repo "$REPO" --comments`.
2. Read the logs or stack traces the issue points at and the implicated code
   paths. At most ONE `Explore` subagent, only if the area is genuinely
   unfamiliar; say why, and make its prompt self-contained and read-only
   (report only, no files).
3. Write `.agents/plans/bug-<issue-number>-<kebab-slug>.md`, at most 80 lines:
   - **Repro:** exact steps or inputs, observed vs expected
   - **Root cause hypothesis:** file:line and the reasoning
   - **Fix plan:** ordered tasks; task 1 is ALWAYS "write the failing test"
     (or "record the red manual repro" when there is no test framework)
   - **Observable truths:** 2 or 3 measurable outcomes that prove the bug is dead
   - **Validation commands:** exact and non-interactive
4. Hand off: this command without `--plan` (the normal path; Step 1's red
   repro gate matches task 1), or `/execute <plan>` when the fix spans
   several files or components.

## Step 0: Pull the context

The issue is the repro source — read all of it, including discussion:

- `gh issue view <NUMBER> --repo "$REPO" --comments`
- Move the board item to "In Progress": `./.claude/scripts/move-issue.sh <NUMBER> "In Progress"`
- Claim the issue for this session: `./.claude/scripts/claim-issue.sh <NUMBER> claim` (auto-detects the worktree; `main` in the main checkout). On `CLAIM COLLISION` (exit 3), stop and ask the user.

Extract from the issue: the observed behavior, the expected behavior, repro steps if given, and any logs/stack traces in the body or comments.

**Never close issues or move them to Done here.** Issues close when the work lands on the default branch (`/merge`, `/ship`, `/commit` on it) through `close-issue.sh`; issues with the close-after-push label wait for the push.

## Step 1: Reproduce first (the contract of this command)

Before touching the fix: **make the bug happen on demand.**

- **If the project has a test framework:** write a failing test that captures the bug. As Fowler puts it, replicate the bug with a test — the test ensures the bug stays dead.
- **If the project has no test framework:** reproduce manually and record the exact repro steps plus observed-vs-expected as a comment on the issue (`gh issue comment <NUMBER> --repo "$REPO" --body "..."`). The template is language-agnostic — a recorded manual repro is a first-class path, not a fallback failure.

**Do not proceed to Step 2 until you have a red repro** — a failing test or a documented, repeatable manual reproduction. If you cannot reproduce it, stop and report what you tried; a fix without a repro is a guess.

## Step 2: Fix

Make the smallest change that turns the repro green. Deviation rules:

1. **Fix bugs inline** — adjacent bugs in the same code path may be fixed in the same change; note them.
2. **Add validation at boundaries** — if the bug entered through an unguarded boundary, the guard is part of the fix.
3. **Fix blockers pragmatically** — if the fix can't land as first envisioned (missing helper, wrong assumption about the code), take the simplest working alternative and document it.
4. **Architecture changes → STOP.** If completing the fix would require changing the project's architecture, adding new dependencies, restructuring the database schema, or altering auth/middleware behavior, STOP and ask before proceeding.

## Step 3: Prove the death

- The failing test from Step 1 now passes (or the manual repro no longer reproduces — re-run the recorded steps).
- Run one targeted validation around the touched code (the affected module's tests, the relevant lint). The per-turn battery still fires at turn end regardless (see workflow.md § Hook Layer).

## Step 4: Close-out

- Check off any acceptance criteria in the issue body that the fix satisfies (`gh issue edit <NUMBER> --repo "$REPO" --body "<updated body>"`)
- Comment the repro + fix summary: what reproduced it, root cause (file:line), what changed, proof it's dead
- **Leave the issue OPEN.** It closes when the fix lands on the default branch.
- Hand off to `/commit` with a `fix:` tag.
