---
description: Land the current branch on the local default branch and close its issues - "merge it", "land it", "merge to main" (or /ship for the whole chain). Never pushes
argument-hint: "[]"
disable-model-invocation: true
---

# Merge: Land the Current Branch Locally

> Repo and board values (`$REPO`, `$OWNER`, `$REPO_NAME`, `$PROJECT_NUMBER`) come from `.claude/project.env`: start each shell call that uses them with `. .claude/project.env &&`.

Merge the current feature branch into the local default branch and close out
the issue: the **local ending** of the ship layer (see workflow.md §5). It
never pushes. The work stays on the local default branch so it can be tested
locally first, and the user pushes it when ready. Use it when you answer to no
one on this repo and the next task needs this work under it. The remote ending — open a PR and let someone else merge — is `/pr`. Pick
per branch, at ship time.

This command is the closing moment for issues (workflow.md §5): an issue
closes when its work lands on the local default branch, through
`.claude/scripts/close-issue.sh`. Issues carrying the close-after-push label
(`CLOSE_AFTER_PUSH_LABEL` in `.claude/project.env`, empty by default) stay
open until the default branch is pushed.

## Step 1: Preconditions

Detect the default branch and check the current state:

```bash
DEFAULT_BRANCH=$(git symbolic-ref --short refs/remotes/origin/HEAD 2>/dev/null | sed 's|^origin/||') \
  || DEFAULT_BRANCH=$(gh repo view --json defaultBranchRef --jq .defaultBranchRef.name)
CUR=$(git branch --show-current)
git status --porcelain
git rev-list --count "$DEFAULT_BRANCH..HEAD" 2>/dev/null || echo "no-local-default-branch"
```

Check, in order:

1. **Not on the default branch.** If `CUR` equals `$DEFAULT_BRANCH`, STOP —
   there's nothing to land; work on the default branch ships via `/commit`
   directly.
2. **Working tree clean.** If `git status --porcelain` is non-empty, STOP and
   point at `/commit` — commit the work before landing it.
3. **Commits ahead.** If the `rev-list` count is `0`, STOP — the branch has
   nothing the default branch doesn't.

## Step 2: Branch-protection guard

**This check runs BEFORE anything is merged or closed.** A protected default
branch would refuse the later push, so landing there locally is a dead end.

```bash
bash .claude/scripts/main-push-guard.sh "$DEFAULT_BRANCH"
```

If it exits non-zero, STOP with:

> The default branch (`$DEFAULT_BRANCH`) is protected — this repo lands work
> via pull requests. Run `/pr` instead.

It passes when the branch is unprotected, or protected only by rulesets the
current user can always bypass (`current_user_can_bypass == "always"`, e.g. a
CI ruleset with an admin bypass): those bind apps and bots, not the admin who
lands and pushes. Classic branch protection, a ruleset you cannot bypass, or
any API failure stops it (fail-safe: landing locally on a repo you can't
verify is the risky path).

## Step 3: Exit the worktree (if inside one)

If this session is inside a worktree (`git worktree list` shows the current
checkout under `.claude/worktrees/`), call `ExitWorktree` with
`action: "keep"`. **Never `remove` before merging — remove deletes the branch
and the work on it.** If already in the main checkout, skip this step.

## Step 4: Safety checks in the main checkout

- `git status --porcelain` — the main tree must be clean.
- No other session is mid-merge: two parallel sessions must **serialize their
  merges** — if another `/merge`, `/ship` or `/execute-isolated` session may be landing
  right now, ask the user before proceeding.

## Step 5: Land

```bash
git merge --no-ff <branch>
```

On conflict, STOP and hand the resolution to the user — never auto-resolve a
merge conflict. (`git merge --abort` restores the pre-merge state if they want
out.)

## Step 6: Close out the issue(s)

For the issue(s) this branch implements (from the plan file's issue reference,
or ask the user — mirror `/execute` Step 0):

1. Tick the acceptance criteria the branch meets, on the issue and on its
   task sub-issues (edit each body). The script reads the boxes; it never
   decides a criterion is met.
2. Run the close sweep with the merge commit:
   ```bash
   ./.claude/scripts/close-issue.sh <NUMBER> "$(git rev-parse HEAD)"
   ```
   It comments the landing, closes sub-issues whose checklist is fully ticked
   (a `type:ops` one only when its operator checklist is done), closes the
   issue once every sub-issue is closed and its own boxes are ticked, moves
   each closed one to Done, releases the claim, and lists the parents and
   epics now left with no open children.
3. **Issues with the close-after-push label are not closed here.** The script
   comments that the work landed, releases the claim and leaves the issue
   open; it closes after the push (Step 7).
4. Relay what the script prints under "Left open" (usually `type:ops`
   operator work or unticked criteria). That is the correct state, not a
   failure.
5. **Parents it lists:** show the user each one's title and unticked
   Definition of Done lines, tick what is verifiably met, and offer to close
   it. Close only on a yes, then `./.claude/scripts/move-issue.sh <N> Done`.
   If the user keeps it open, comment what is left.

## Step 7: Report (no push)

Nothing is pushed. Tell the user how many commits the local default branch now
holds that the remote does not:

```bash
git rev-list --first-parent --count "origin/$DEFAULT_BRANCH..$DEFAULT_BRANCH"
```

They push when ready: `git push origin "$DEFAULT_BRANCH"`, never forced. A
non-fast-forward rejection means the remote moved: merge it into the local
default branch first. A policy rejection means the repo wanted `/pr`.

If Step 6 left issues open for the close-after-push label, list them with the
command to run once the push has gone through:
`./.claude/scripts/close-issue.sh <N> "$(git rev-parse origin/$DEFAULT_BRANCH)" --after-push`.

## Step 8: Cleanup — explicit, default KEEP

Ask the user:

> Delete the worktree and branch now? Default is **keep** — `/continue` offers
> garbage collection of fully-merged branches later.

Only on an explicit yes:

```bash
git worktree remove .claude/worktrees/<name>   # worktree FIRST —
git branch -d <branch>                         # a branch checked out in a worktree cannot be deleted
```

If `git worktree remove` refuses (dirty worktree, exit 128), surface it and
ask before retrying with `--force`. Deletion is never a side effect of
landing.

## What this command does NOT do

- It does not run on the default branch (nothing to land).
- It does not merge when the default branch is protected — it redirects to `/pr`.
- It does not auto-resolve conflicts, force-push, or rewrite history.
- It does not delete branches or worktrees without an explicit yes.
- It does not push. The local default branch is pushed by the user, when ready.
