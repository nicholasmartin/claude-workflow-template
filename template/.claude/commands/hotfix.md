---
description: Urgent fix for something broken now, speed first - "production is broken", "hotfix this", "urgent fix", "the site is down". Single agent, no plan ceremony, board Status only
argument-hint: "[issue-number-or-description] [--plan]"
disable-model-invocation: true
---

# Hotfix: Ship the Fix Fast

> Repo and board values (`$REPO`, `$OWNER`, `$REPO_NAME`, `$PROJECT_NUMBER`) come from `.claude/project.env`: start each shell call that uses them with `. .claude/project.env &&`.

## Target

$ARGUMENTS

## When to use

Production-impacting breakage where speed beats ceremony: something is broken *now* and the fix path is clear. No plan file, no PRD lookup, no subagents — one agent, smallest correct fix, out the door.

**Escalate if unclear:** if the root cause isn't obvious after a fast
diagnosis, plan first (below), or use `/bug` if a proper failing-test-first fix
is warranted.

## Plan first (only when asked, or `--plan`)

Use this to pin the root cause down before shipping. It writes a tiny plan
and stops: no subagents, no board writes, no code change.

1. Read the report (`gh issue view <NUMBER> --repo "$REPO"`
   for an issue number, otherwise the description given).
2. Read only the directly implicated files. Follow the error to its source; no
   codebase survey.
3. Write `.agents/plans/hotfix-<kebab-slug>.md` with exactly five sections, at
   most 40 lines: **What's broken** (symptom and evidence), **Root cause**
   (file:line and the mechanism), **The fix**, **Risk** (what could regress and
   how you would notice), **Validation** (1 to 3 exact commands). If it will
   not fit in 40 lines, it is not a hotfix: say so and suggest `/execute` or
   `/plan-feature`.
4. Hand off: run this command again without `--plan` to ship it.

## Step 0: Link the issue (if one exists)

If the argument is (or references) an existing GitHub issue:

- Read the issue body: `gh issue view <NUMBER> --repo "$REPO"`
- Move the board item to "In Progress": `./.claude/scripts/move-issue.sh <NUMBER> "In Progress"`
- Claim the issue for this session: `./.claude/scripts/claim-issue.sh <NUMBER> claim` (auto-detects the worktree; `main` in the main checkout). On `CLAIM COLLISION` (exit 3), stop and ask the user.

**Status only — a hotfix never sets the Phase field.** (The script above only touches Status; never pass a phase anywhere.)

If no issue exists, skip this step entirely; **do not create one** — issue ceremony is exactly what a hotfix sheds.

**Never close issues or move them to Done here.** Issues close when the work lands on the default branch (`/merge`, `/ship`, `/commit` on it) through `close-issue.sh`; issues with the close-after-push label wait for the push.

## Step 1: Diagnose fast

Read the failure (error output, logs, the reported symptom) and find the smallest correct fix. Read only the directly implicated files.

Deviation rules at this weight:

1. **Fix bugs inline** — if the diagnosis surfaces an adjacent bug in the same code path, fixing it in the same change is OK.
2. **Add validation at boundaries** — if the breakage came through an unguarded boundary (user input, API response), guarding it is part of the fix.
3. **Architecture changes → STOP.** If completing the fix would require changing the project's architecture, adding new dependencies, restructuring the database schema, or altering auth/middleware behavior, STOP and ask before proceeding. A hotfix that needs architecture is not a hotfix.

## Step 2: Fix + prove it

Apply the fix. Then demonstrate the broken behavior is gone with **one targeted validation** — re-run the failing command, hit the broken endpoint, reproduce the original symptom. Not the full suite: the per-turn battery still fires at turn end regardless (see workflow.md § Hook Layer).

## Step 3: Hand off

Report what was broken, what changed, and the proof it's fixed. Then run `/commit`:

- The commit tag MUST be `fix:` — `hotfix` is not a Conventional Commits type.
- Leave the issue open. It closes when the fix lands on the default branch (`/commit` on it, the usual hotfix case, or `/ship` / `/merge` for branch work, or a merged PR), through `close-issue.sh`.
