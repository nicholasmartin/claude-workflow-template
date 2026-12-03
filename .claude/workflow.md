# Claude Workflow Template Workflow: GitHub-Driven Project Management

**Version:** 1.0
**Status:** Active

This document defines how Claude Workflow Template manages work through GitHub Issues, Projects, and Claude Code slash commands. It is the single reference for the workflow system and should be updated whenever the process changes.

---

## 1. Core Principles

- **GitHub is the source of truth** for what needs to be done, what's in progress, and what's complete.
- **PRD files stay in the repo** (`.claude/*.md`) for holistic specs, architecture, and cross-cutting concerns. They are version-controlled and reviewable.
- **Plan files stay in the repo** (`.agents/plans/*.md`) as detailed implementation guides with code patterns, context references, and validation commands.
- **GitHub Issues track status.** Plan files describe how to build. PRDs describe what to build.
- **One project board, multiple views.** Views provide different perspectives (bugs, active work, backlog, epics) without duplicating data.

---

## 2. GitHub Project Structure

### Project Board

- **Project:** Claude Workflow Template Roadmap (#18)
- **Project ID:** `PVT_kwHOAC3aXM4BdVs6`
- **Repo:** `nicholasmartin/claude-workflow-template`
- **Config file:** `.claude/project.env` holds the repo, owner, project number and the board and field ids below, plus the branch and closing settings (plain `KEY=value`, committed, ids and settings only, never secrets). The shell scripts source it through `.claude/scripts/project-env.sh` and the Node scripts read it through `project-config.mjs`; both fall back to the init-time values when the file is missing. Slash commands write `$REPO`, `$OWNER`, `$REPO_NAME` and `$PROJECT_NUMBER` and start each shell call that uses them with `. .claude/project.env &&`. Change an id there, not in a script; keep this section and the fallbacks in step with it.

### Custom Fields

| Field             | Type          | Values                                  | Purpose                                                             |
| ----------------- | ------------- | --------------------------------------- | ------------------------------------------------------------------- |
| **Status**        | Single select | Backlog, Ready, In Progress, In Review, Done | Workflow state ("In Review" = work complete but not yet landed on the default branch: a PR awaiting review — set by `/pr`, resolved by `/continue` reconcile — or a task sub-issue whose mapped tasks are validated + verified mid-execution, set by `/execute`) |
| **Phase**         | Single select | Phase 1-N (add new phases as needed)    | Groups work by development phase                                    |
| **Priority**      | Single select | Low, Medium, High, Critical             | Importance ranking                                                  |

### Views

| View            | Layout                    | Filter                       | Purpose                                         |
| --------------- | ------------------------- | ---------------------------- | ----------------------------------------------- |
| **Epics**       | Table (hierarchy enabled) | `has:phase`                  | Phase-level overview with expandable sub-issues |
| **Bugs**        | Board                     | `label:type:bug`             | All bugs, grouped by status                     |
| **Active Work** | Board (by Status)         | `status:Ready,"In Progress","In Review"` | Daily working view, no backlog noise            |
| **Backlog**     | Board                     | `status:Backlog`             | Everything not yet started                      |

### Automations

| Automation   | Trigger                   | Action               |
| ------------ | ------------------------- | -------------------- |
| Auto-add     | New issue created in repo | Add to project board |
| Item closed  | Issue closed              | Set Status to Done   |
| Auto-archive | Item in Done for 14+ days | Archive item         |

> **Automations are optional UI configuration** — they must be enabled manually in the project's ⚙ Workflows settings (`/init-project` Step 8 prompts this) and cannot be created or verified via the API. **No command relies on them:** `close-issue.sh` moves closed items to Done explicitly via `move-issue.sh`. When enabled, automations are a redundant safety net covering closes that happen outside it (UI, raw `gh issue close`).

---

## 3. Issue Hierarchy

Work is organized in a three-level hierarchy using GitHub's parent/sub-issue feature:

```
Phase Epic (parent issue)
  e.g., #1 "Phase 1: Foundation"
  - Summary of the phase goals
  - Links to PRD section
  - Progress bar auto-calculated from sub-issues
  |
  +-- Feature Issue (sub-issue)
  |     e.g., #5 "Add user authentication"
  |     - User story
  |     - Context/problem description
  |     - WITHOUT task sub-issues: full acceptance criteria (checkboxes)
  |     - WITH task sub-issues: thin Definition of Done only (≤3 cross-cutting
  |       boxes — suite green, typecheck, docs); the sub-issues ARE the
  |       decomposed acceptance criteria, and the progress bar tracks them
  |     - Link to plan file (.agents/plans/*.md)
  |     - Labels: phase, type, area (priority is a BOARD FIELD only — no label)
  |     |
  |     +-- Task Sub-issue (for 5+ step features)
  |           e.g., "Task: Configure JWT token refresh"
  |           - AUTHORITATIVE acceptance criteria for its slice (checkboxes,
  |             generated from the plan's task VALIDATE/DONE lines)
  |           - Mapped to plan tasks via the plan's TASK SUB-ISSUES table
  |           - Lifecycle: Ready → In Progress (first mapped task starts) →
  |             In Review (tasks validated + verified) → closed at ship time
  |           - `Ops:`-titled + `type:ops` labeled = operator/dashboard work:
  |             executors skip it; the parent can't close until it's done
  |
  +-- Feature Issue (sub-issue)
        ...
```

### When to create each level

- **Phase Epic:** Once per development phase. Created when a new phase begins.
- **Feature Issue:** One per distinct feature or piece of work. Created by `/plan-feature`.
- **Task Sub-issue:** Created by `/plan-feature` for features with 5+ implementation steps (including `type:ops` sub-issues for operator steps). Acceptance criteria live at the lowest level that exists: on sub-issues when they exist, on the feature issue otherwise. A feature issue closes only when all its sub-issues are closed AND its Definition of Done is ticked.

### Phase-less issues

Not all issues belong to a phase. Bugs, polish items, and ad-hoc improvements may exist without a Phase field. These are tracked by Status and visible in the Backlog, Active Work, and Bugs views.

---

## 4. Labels

Labels categorize issues for filtering. Applied to individual issues, not epics.

### Label Taxonomy

| Category     | Labels                                                                                          | Purpose                       |
| ------------ | ----------------------------------------------------------------------------------------------- | ----------------------------- |
| **Phase**    | `phase:1` through `phase:N` (add more as needed)                                                | Which development phase       |
| **Type**     | `type:feature`, `type:bug`, `type:infra`, `type:polish`, `type:dx`, `type:tech-debt`, `type:docs`, `type:ops` | What kind of work (`type:ops` = operator/dashboard step — carried as a task sub-issue, never executed or moved by agents) |
| **Area**     | (project-specific, add as needed)                                                                | What part of the system       |
| **Source**   | `source:research`, `source:user-report`, `source:internal`                                      | Where the issue came from     |
| **Worktree** | `worktree:<name>` (dynamic — created/removed by `claim-issue.sh`, never pre-created)             | Session ownership claim (see section 10) |

---

## 5. Workflow: From Idea to Done

### Full Lifecycle

```
1. PRD defines the feature          .claude/PRD.md or .claude/PRD-*.md
                                    (version-controlled, holistic spec)
   |
   v
2. /plan-feature creates:
   - Plan file                      .agents/plans/{name}.md
                                    (detailed implementation guide, incl. the
                                    TASK SUB-ISSUES mapping table)
   - GitHub feature issue            As sub-issue of Phase Epic
                                    (context + thin DoD when sub-issues exist;
                                    full AC checkboxes otherwise)
   - Task sub-issues (5+ steps)     Under the feature issue — THE acceptance
                                    criteria carriers, AC generated from the
                                    plan's task VALIDATE/DONE lines; operator
                                    steps become type:ops sub-issues
   |
   v
3. /execute reads the plan file     Implements step by step
   - Moves the FEATURE issue to     "In Progress" (+ parent-only claim)
   - Moves each sub-issue to        "In Progress" when its first mapped
                                    task starts (never bulk)
   - On a sub-issue's last task     Ticks its AC, comments, moves it to
     validated + verified           "In Review" (done, not yet landed)
   - type:ops sub-issues            Skipped — reported as outstanding
   |
   v
4. /commit commits the code
   - Comments on related issues     With commit hash — parents AND the
                                    sub-issues whose mapped tasks landed
   - Checks off AC checkboxes       On sub-issues (authoritative) and the
                                    parent's DoD
   - ON THE DEFAULT BRANCH:         The commit is the landing: runs
                                    close-issue.sh (the closing rule below)
   - ON A FEATURE BRANCH:           Never closes — work hasn't landed yet.
                                    Points at the ship step below.
   |
   v
5. THE SHIP STEP (branch work only) — pick per branch, at ship time:

   /ship (the whole chain)          /commit + /merge Steps 1-6 + the project's
                                    post-merge steps + cleanup, ends at the
                                    local default branch
   /merge (local ending)            Lands the branch on the default branch
   - branch-protection guard        (protected -> redirected to /pr)
   - git merge --no-ff, never pushes (test locally, push when ready)
   - close-issue.sh: closes issues, board -> Done, releases claim
     (close-after-push label: comment only, closes after the push)
   - branch/worktree kept by default (deletion is explicit)

   /pr (remote ending)              Opens a pull request
   - board -> "In Review"           Issue stays open, claim stays held
   - Closes #N fires when the PR    is merged by a reviewer
   - /continue reconcile afterwards: pull, board -> Done, release claim,
     stack-aware branch GC
```

### The closing rule (one rule, one script)

**An issue closes when its work lands on the local default branch**: at
`/merge`, at `/ship` (which follows `/merge`), or at `/commit` when the commit
is made on the default branch. A PR merged on GitHub lands it too;
`/continue`'s reconcile does the bookkeeping. Nothing closes issues from an
unmerged feature branch (escape hatch: `/commit --close`), and nothing closes
during implementation.

**Optional exception: the close-after-push label.** When closing an issue is
visible outside the repo (a client tracker that syncs from GitHub, a "ready
for testing" signal), set `CLOSE_AFTER_PUSH_LABEL` in `.claude/project.env`
(for example `source:client`). Issues carrying that label stay open at landing
(comment, tick criteria, claim released) and close once the default branch is
pushed: `close-issue.sh <N> <pushed-sha> --after-push`. The default is empty:
no such label, every issue closes at landing.

Every close goes through **`.claude/scripts/close-issue.sh <N> <landing-sha>
[--after-push] [--dry-run]`** (logic in `close-issue.mjs`, tests in
`close-issue.test.mjs`, run with `node --test`). The caller ticks the criteria
the work meets first; the script then:

1. comments the landing (skipped when the issue is already closed);
2. closes each open sub-issue whose checklist is fully ticked; one with an
   unticked box or no ticked box stays open, `type:ops` included, so
   operator work never closes on code landing alone;
3. closes the issue only when every sub-issue is closed and its own boxes are
   ticked (a `type:ops` issue also needs at least one ticked box);
4. moves every closed issue to Done (`move-issue.sh`) and releases the issue's
   claim (`claim-issue.sh`), closed or not, since the branch has landed;
5. runs `board-drift.mjs parents --issues <closed>` and prints the parents and
   epics left with no open children. The caller offers those to the user.

For an open issue with the close-after-push label and no `--after-push`, it
only comments and releases the claim. Callers: `/commit` (on the default
branch), `/merge`, `/ship`, and `/continue` reconcile (`--after-push` for a
labelled issue, since a merged PR is already on the remote).

Pushing is a separate, later step: an issue is done when its work is on the
local default branch, even before the push. Push soon after, so the remote
never shows closed issues for code it does not have for long.

### Quick fixes and bugs

Not every change needs a plan file. For small bugs and quick fixes:

```
1. Pick an issue from the board
2. Implement the fix
3. /commit (links to the issue; on the default branch, closes it via
   close-issue.sh), or /ship from a branch
```

---

## 6. Issue Creation Checklist

Every time a GitHub issue is created (by any command or manually), complete these steps:

### Pre-creation: Deduplication & parent lookup

Before creating any issue, always run these checks:

1. **Search for duplicates.** Query open issues for overlapping scope:

   ```bash
   . .claude/project.env && gh issue list --repo "$REPO" --state open --json number,title,labels --limit 200 --jq '.[] | "#\(.number): \(.title)"'
   ```

   If an existing issue covers the same work, update it instead of creating a new one.

   **`create-issue.sh` enforces this step.** Before creating, it runs
   `board-drift.mjs dupes --title "..."`, which compares the title with every
   open issue and every issue closed in the last 60 days. A strong match
   (near-identical title) stops the script with exit code 3 and lists the
   candidates; weaker matches print as a note. Rerun with `--force-new` only
   when the work is genuinely new, usually with `--related N` (adds
   "Related: #N" to the body). Work that ships under a new number is the main
   way old issues stay open. If the check itself fails (a `gh` outage), it
   warns and creates anyway.

2. **Find the parent epic.** If the work belongs to a phase or epic, query its sub-issues to confirm the issue doesn't already exist there:
   ```bash
   . .claude/project.env && gh api graphql -f owner="$OWNER" -f name="$REPO_NAME" -f query='query($owner: String!, $name: String!) { repository(owner: $owner, name: $name) { issue(number: EPIC_NUM) { subIssues(first: 50) { nodes { number title } } } } }' --jq '.data.repository.issue.subIssues.nodes[]'
   ```

### The canonical path: create-issue.sh

One call performs every required step (create + labels + board add + Status/Priority/Phase fields + optional epic link):

```bash
./.claude/scripts/create-issue.sh --title "..." --body-file <path> \
  --labels "phase:1,type:feature" \
  --phase "Phase 1" --priority High --status Backlog --parent <epic-number>
```

Rules the script enforces (and that still apply if an issue is ever created manually):

1. Every issue goes on the project board — labels alone do not set board fields
2. Status is always set (Backlog for new issues unless specified)
3. Priority is always set — on the board field only (`--priority`); there are no priority labels
4. Every issue with a Phase field must be linked to its epic (`--parent`)
5. Board moves later use `./.claude/scripts/move-issue.sh <number> <status>`
6. No near-duplicate title (the guard above; `--force-new` overrides)

If the board's "Auto-add" workflow already added the issue, the script finds
the existing item instead of failing.

### Field IDs Reference

<!-- These IDs are populated by /init-project during setup. The scripts read them from .claude/project.env; this table mirrors it. -->

| Field    | Field ID                         | Option IDs                                                   |
| -------- | -------------------------------- | ------------------------------------------------------------ |
| Status   | `PVTSSF_lAHOAC3aXM4BdVs6zhX37pk`            | Backlog: `5bc12968`, Ready: `99ecc1d7`, In Progress: `0e4738bd`, In Review: `1faa23f0`, Done: `43f67a5a` |
| Phase    | `PVTSSF_lAHOAC3aXM4BdVs6zhX37r4`             | Phase 1: `641b0bf7`, Phase 2: `f45eadc2`, Phase 3: `130d8ae1`, Phase 4: `1e65766f`, Phase 5: `0e55d6cf`, Phase 6: `c9c4e3db`, Phase 7: `07b5f671`                             |
| Priority | `PVTSSF_lAHOAC3aXM4BdVs6zhX37sw`          | Low: `4d7f44bd`, Medium: `310a25b0`, High: `1f398a02`, Critical: `1620f2b7` |

### Under the hood: what create-issue.sh does

For reference (and for cases the script doesn't cover), the raw sequence:

```bash
# 1. Create issue
ISSUE_URL=$(gh issue create --repo nicholasmartin/claude-workflow-template \
  --title "Feature title" \
  --label "phase:1,type:feature" \
  --body "...")

# 2. Get issue node ID
ISSUE_NUM=$(echo "$ISSUE_URL" | grep -o '[0-9]*$')
ISSUE_ID=$(gh api graphql -f query='query { repository(owner: "nicholasmartin", name: "claude-workflow-template") { issue(number: '$ISSUE_NUM') { id } } }' --jq '.data.repository.issue.id')

# 3. Add to project board
ITEM_ID=$(gh api graphql -f query="mutation { addProjectV2ItemById(input: { projectId: \"PVT_kwHOAC3aXM4BdVs6\", contentId: \"$ISSUE_ID\" }) { item { id } } }" --jq '.data.addProjectV2ItemById.item.id')

# 4. Set fields (Phase, Priority) in a single mutation
gh api graphql -f query="mutation {
  phase: updateProjectV2ItemFieldValue(input: { projectId: \"PVT_kwHOAC3aXM4BdVs6\", itemId: \"$ITEM_ID\", fieldId: \"PVTSSF_lAHOAC3aXM4BdVs6zhX37r4\", value: { singleSelectOptionId: \"<PHASE_OPTION_ID>\" } }) { projectV2Item { id } }
  priority: updateProjectV2ItemFieldValue(input: { projectId: \"PVT_kwHOAC3aXM4BdVs6\", itemId: \"$ITEM_ID\", fieldId: \"PVTSSF_lAHOAC3aXM4BdVs6zhX37sw\", value: { singleSelectOptionId: \"<PRIORITY_OPTION_ID>\" } }) { projectV2Item { id } }
}"

# 5. Add as sub-issue of Phase Epic (if applicable)
gh api graphql -f query="mutation { addSubIssue(input: { issueId: \"<EPIC_NODE_ID>\", subIssueId: \"$ISSUE_ID\" }) { issue { number } subIssue { number } } }"
```

---

## 7. Slash Command Integration

Each slash command interacts with GitHub in specific ways:

### /plan-feature

- **Reads:** PRD files, open issues, project board state
- **Spawns:** three concurrent research scouts — codebase patterns, external research, testing patterns (see section 9, Subagent Layer)
- **Creates:** Plan file in `.agents/plans/` (including Integration Contracts and TASK SUB-ISSUES sections), GitHub feature issue (as sub-issue of Phase Epic; thin DoD when sub-issues exist), task sub-issues for 5+ step features (AC generated from the plan's task blocks; operator steps as `type:ops`), then writes the sub-issue numbers back into the plan's mapping table
- **Updates:** Adds issues to project board, applies labels, sets board fields (Phase, Priority per section 6)

### /execute

- **Reads:** Plan file (passed as argument)
- **Spawns:** one task verifier per completed task + a final Observable-Truths verifier (see section 9, Subagent Layer)
- **Updates:** Moves the feature issue to "In Progress" + claims it (parent-only, `claim-issue.sh` — see section 10). Per the plan's TASK SUB-ISSUES map: each sub-issue moves to "In Progress" when its first mapped task starts, and to "In Review" (AC ticked, comment) once its mapped tasks are validated + verified. `type:ops` sub-issues are never touched. Small features without sub-issues: checks off AC on the feature issue as steps complete
- **Post-execution:** Comments on the feature issue with summary (including verifier verdicts), reports outstanding `type:ops` work, notes readiness for `/commit` — never closes or moves anything to Done

### /execute-team

- **Reads:** Plan file (passed as argument), especially its Integration Contracts section
- **Spawns:** teammate agents (2–5) via the experimental agent-teams feature (`CLAUDE_CODE_EXPERIMENTAL_AGENT_TEAMS`) — the lead distributes contract slices and coordinates; falls back to `/execute` with a clear message when the flag is unset, which is the default: turning it on is a settings change the user makes. Several unrelated issues at once go through `/execute-isolated` instead, one worktree each (see section 9, Subagent Layer)
- **Updates:** Moves the feature issue to "In Progress" via `move-issue.sh`, claims it (parent-only, `claim-issue.sh` — see section 10); the lead drives the same sub-issue lifecycle as `/execute` (In Progress on pickup, AC + "In Review" on verification, `type:ops` skipped)
- **Post-execution:** Comments a per-agent summary; leaves the issue open; it closes when the work lands on the default branch (section 5, the closing rule)

### /execute-isolated

- **Reads:** Plan file (passed as argument) — read in full **before** entering the worktree (worktrees branch from the remote default branch; an uncommitted plan file won't exist inside)
- **Spawns:** whatever the plan's recommended executor spawns — `/execute`'s verifier roster by default, or `/execute-team`'s teammates when the plan recommends the team executor and the agent-teams flag is set (flag unset → single-agent `/execute` inside the same worktree)
- **Updates:** Moves board item to "In Progress" via `move-issue.sh`, claims the issue for the run's worktree (`claim-issue.sh <N> claim <slug>` — see section 10)
- **Post-execution:** `/commit` runs on the worktree branch (comments + AC only — no close off the default branch), then the command **ends at the commit seam**: branch and worktree kept, issue open, claim held. It reports the two ship endings — `/merge` or `/pr` — and stops. Rollback path: `ExitWorktree (remove)` + claim release — the main tree is never touched
- **Fallback:** falls back to plain `/execute` with a clear message when worktree tools are unavailable

### /hotfix

- **Reads:** Issue body, if an issue number was given (an issue is optional — never created)
- **Updates:** Moves board item **Status** to "In Progress" via `move-issue.sh` — Status only, never the Phase field; claims the issue (`claim-issue.sh` — see section 10)
- **No plan file, no subagents:** speed-first single agent; hands off to `/commit` with a `fix:` tag
- **Plan first (`--plan`, or when asked):** writes `.agents/plans/hotfix-<slug>.md` (at most 40 lines: broken, root cause, fix, risk, validation) and stops; no board writes, no subagents
- **Manual only** (`disable-model-invocation`): a hotfix is the user's call

### /bug

- **Reads:** Issue body **and comments** (`gh issue view --comments`) — the issue is the repro source
- **Contract:** a failing repro (test, or recorded manual repro) must exist **before** any fix is applied
- **Updates:** Moves board item to "In Progress" via `move-issue.sh`, claims the issue (`claim-issue.sh` — see section 10), checks off satisfied AC, comments repro + fix summary; leaves the issue open (it closes when the fix lands on the default branch)
- **Plan first (`--plan`, or when asked):** writes `.agents/plans/bug-<issue>-<slug>.md` (at most 80 lines, task 1 is always the failing test) and stops; no board writes; at most one `Explore` scout, stated

### /chore

- **Does not interact with GitHub** (like `/create-prd`) — no issue created, linked, or closed; no board calls; no plan file; no subagents
- **Post-execution:** hands off to `/commit` with a `chore:` (or `docs:`) tag; `/commit`'s issue step naturally no-ops

### /plan-hotfix

- **Reads:** Issue body if a number was given, plus directly implicated files only
- **Creates:** Minimal plan file `.agents/plans/hotfix-<slug>.md` (≤40 lines) — no board writes
- **Same as `/hotfix --plan`;** kept as a separate file because `/dispatch` (Level 7) routes to it

### /plan-bug

- **Reads:** Issue body + comments, referenced logs/traces, implicated code paths
- **Creates:** Minimal plan file `.agents/plans/bug-<issue>-<slug>.md` (≤80 lines) with a failing-test-first task order — no board writes
- **Same as `/bug --plan`;** kept as a separate file because `/dispatch` (Level 7) routes to it

### /commit

- **Reads:** Open issues list to find related issues
- **Updates:** Comments on related issues with commit hash — parents AND the task sub-issues whose mapped tasks the commit completes — and checks off completed AC on each (sub-issue ACs are what the close sweep depends on). **Closing is gated on the default branch:** on it, runs `close-issue.sh <N> <commit>` (section 5, the closing rule). On a feature branch: never closes/moves/releases; points at `/ship` / `/merge` / `/pr` instead (escape hatch: `/commit --close`).
- **Parent check:** the parents `close-issue.sh` lists are offered for close (DoD shown, closes only on a yes).
- **AI context tracking:** When staged files include AI context assets (`.claude/rules/`, `.claude/commands/`, `.claude/docs/`, `.claude/skills/`, `CLAUDE.md`, `.claude/workflow.md`), a `Context:` section is appended to the commit body describing what changed and why.

### /merge

- **Reads:** current branch state; the issue(s) the branch implements (plan file or ask)
- **Guards:** refuses on the default branch; requires a clean tree; **branch-protection guard** — `.claude/scripts/main-push-guard.sh <default>`: passes when the branch is unprotected or protected only by rulesets the current user can always bypass (`current_user_can_bypass == "always"`, e.g. a CI ruleset with an admin bypass, which binds apps and bots); classic protection, a non-bypassable ruleset, or any API failure stops → redirected to `/pr` before anything mutates
- **Does:** `ExitWorktree (keep)` if needed, serialized `git merge --no-ff` onto the local default branch: the local ship ending. **Never pushes:** the work is tested locally and the user pushes the default branch when ready
- **Updates:** ticks the AC the branch meets, then `close-issue.sh <N> <merge-sha>` (section 5, the closing rule): landing comment, sub-issue sweep, parent close when all subs are closed + DoD ticked, board → Done, claim release; open `type:ops` sub-issues correctly keep the parent open; issues with the close-after-push label stay open until the push. The parents and epics it lists are offered to the user (DoD shown first)
- **Never:** auto-resolves conflicts, force-pushes, or deletes branches/worktrees without an explicit yes (default: keep — `/continue` GCs later)

### /ship

- **Does:** the usual end of a branch in one command, ending at the local default branch: commit what is here (follows `/commit`), land the branch (follows `/merge` Steps 1 to 6), run the project's own post-merge steps when its `CLAUDE.md` names any (code generation, a dev schema push), remove the landed worktree and branch, offer to delete other merged branches, then report where things are and what is still open
- **Differs from /merge:** cleanup is the default (`--keep` to keep). The close-out is the same `close-issue.sh`, so issues with the close-after-push label stay open until the push here too
- **Never:** pushes, releases, forces anything, or touches other worktrees. Manual only (`disable-model-invocation`)

### /pr

- **Reads:** current branch state; the issue the branch implements (plan file or ask)
- **Does:** pushes the branch, opens the PR (`--reviewer`, `--draft` passthrough; duplicate-PR is reported, not an error) with `Closes #<issue>` in the body — the remote ship ending. **Never merges** (no `gh pr` merge subcommand — merging is the reviewer's call)
- **Updates:** board → "In Review" via `move-issue.sh`, comments the PR URL on the issue. Issue stays open, claim stays held, branch + worktree stay alive (review feedback lands in place; stack follow-up work on top in the same worktree)
- **Afterwards:** the PR merge closes the issue via `Closes #N`; `/continue`'s reconcile finishes the bookkeeping (see below)

### /continue

- **Reads:** Project board state, open issues, git status + `git worktree list` + a **merged-PR probe** over local branches (auto-gathered via `.claude/scripts/board-state.sh` + inline bash)
- **Reconciles (Step 2):** for each local branch whose PR merged upstream: pulls the default branch, runs `close-issue.sh <N> <merge-sha>` (always, even when `Closes #N` already closed the issue; `--after-push` for an issue with the close-after-push label, since a merged PR is on the remote): sub-issue sweep, board → Done, claim release, a parent with open `type:ops` sub-issues stays open and is reported; then **stack-aware** branch GC: never deletes a branch with local descendants (offers `git rebase --onto` instead); otherwise consent-gated `git branch -D` (squash-merges defeat `-d`; the PR's merged state is the authority), worktree removal first
- **Purpose:** Resume work by showing current state and suggesting next tasks. Claim-aware: surfaces `worktree:*` ownership, skips issues claimed by other sessions, flags stale claims (see section 10); reports the local commits waiting for a push
- **`/continue status`:** the progress view (phase progress, board counts, claims, recently closed, up next, blockers, unpushed count) without the cleanup offers or the "what next" question

### /status

- **Reads:** Project board state, open/closed issues, git log + `git worktree list` (auto-gathered via `.claude/scripts/board-state.sh` inline bash)
- **Purpose:** Progress report across all phases, including session-claim ownership (report-only — see section 10)
- **Same view as `/continue status`**; keep the two in step

### /prime

- **Reads:** `CLAUDE.md`, the list of `.claude/rules/` and `.claude/docs/`, branch, worktrees, recent log, the unpushed count, and `board-state.sh --summary` (status counts plus In Progress, In Review and Ready items; the full `board-state.sh` dump carries every issue body)
- **Never:** lists every tracked file, reads the PRDs by default, or writes anything. Read-only; `/continue` is the full resume

### /recap

- **Reads:** git log, working tree status, the branch diff, the issue when the work is tied to one, and the conversation itself (the WHY usually lives there, not in the diff)
- **Purpose:** Explain the work just done in plain English at a 15-year-old reading level — problem, what got built, what was tricky, what is still open, what is next. No file paths, no function names, no code blocks. Read-only: it never edits, commits, or touches the board, and a compressed output style active in the session does not apply to its output
- **Does not interact with GitHub beyond reading** an issue for context

### /create-prd

- **Creates:** PRD file in `.claude/` directory
- **Does not interact with GitHub** (PRDs are repo files, not issues)

---

## 8. Hook Layer (Deterministic Validation)

Validation conditions live in the harness, not in prompt prose. The agent supplies judgment (fixes, decisions); code supplies the triggers and the pass/fail checks. Configured in `.claude/settings.json`, implemented in `.claude/hooks/`. Besides the three validation tiers below, one guard runs before a command (see "Guards before a command runs").

### The Three Tiers

| Tier | Script | Trigger | Cost | Fail behavior |
| ---- | ------ | ------- | ---- | ------------- |
| **Per-edit** | `post-edit-lint.sh` | `PostToolUse` on Write\|Edit | ~ms (single file) | **Advisory** — exit 2 feeds stderr to the agent as feedback; the edit is never undone. Mid-flight breakage is legitimate. |
| **Per-turn** | `stop-validate.sh` | `Stop` (turn ending) | seconds (incremental) | **Blocking** — exit 2 prevents the turn from ending; stderr becomes the agent's fix instructions. |
| **Per-ship** | `pre-commit-scan.sh` | invoked by `/commit` (+ `.husky/pre-commit` on JS repos) | ~ms (staged files) | **Warn** — always exits 0; `/commit` relays findings and asks the user whether to proceed. |

### What each tier checks

- **Per-edit:** `.sh` → `bash -n`; `.ts/.tsx/.js/.jsx` → single-file `eslint --cache` (note: add `.eslintcache` to `.gitignore`). Other extensions skip instantly.
- **Per-turn:** `tsc --noEmit --incremental` when `tsconfig.json` exists; then the project-local battery (below).
- **Per-ship:** staged files scanned for `TODO/FIXME/HACK/XXX`, empty function bodies, empty `catch` blocks, `.only`/`.skip` in test files.

### Guards before a command runs (PreToolUse)

`.claude/hooks/git-guard.py` runs before every Bash command that mentions git
(a `PreToolUse` hook on `Bash`, wired in `settings.json`) and blocks two
things with exit 2, its reason on stderr:

- **A commit that would carry a secret.** Before any `git commit` it scans
  what the commit could include: the added lines of every tracked change,
  staged or not, and every new file git does not ignore (so
  `git add -A && git commit` in one command is covered too). Only patterns
  that are almost never anything but a credential: private keys,
  `sk_live_`/`sk_test_` secret keys, GitHub, Anthropic, OpenAI, AWS, Google,
  Slack and PostHog keys, and any `.env` file other than `.env.example`.
  Lines marked fake, example, dummy, placeholder or redacted pass. A project
  adds its own vendor formats to `SECRET_PATTERNS`, known-safe files to
  `ALLOWED_PATHS` and published demo values to `PUBLIC_VALUES`. It is quick
  (well under a second) and complements a server-side scan such as gitleaks
  in CI, which only runs after the push.
- **A force push, a push to a release branch, and deleting a protected
  branch on the remote.** Branch names come from `.claude/project.env`:
  `PROTECTED_BRANCHES` (never deleted; default `main,master`) and
  `RELEASE_BRANCHES` (never pushed to from a session; default none). A
  release script that pushes by itself, outside the Bash tool, is unaffected.

Overrides, for the user only, in the session's environment:
`WORKFLOW_SECRET_SCAN=0` for a proven false positive, `WORKFLOW_PUSH_GUARD=0`
for the push rules. The guard never blocks on its own failure (unreadable
input or a git error passes).

### Design rules

- **Graceful degradation:** every check first detects its tool (`package.json` + `npx --no-install`); missing tooling means silent exit 0, never an error. The template is language-agnostic.
- **Cross-file checks belong to the Stop tier** (tsc can't meaningfully check one file); single-file checks belong to the per-edit tier. Test suites are in neither by default — too slow for a hook timeout; put them in the plan's validation commands or opt in via the local battery.
- **Loop guard:** `stop-validate.sh` exits 0 when `stop_hook_active` is true (Claude Code also force-overrides after 8 consecutive blocks).
- **Hooks run from the launch directory**, not the project root — scripts resolve paths via `$CLAUDE_PROJECT_DIR`.

### Extension point: the project-local battery

Create `.claude/hooks/validate-local.sh` (executable, exit non-zero on failure) to add project-specific checks to the Stop tier — migrations sanity, fast test subsets, custom invariants. It is intentionally NOT part of the template: it belongs to each project and survives template syncs.

**Example pattern: typecheck what the turn changed, in a monorepo.** The root
`tsc` check above does nothing when there is no root `tsconfig.json`, which is
the usual monorepo layout. A battery that fills the gap:

1. Collect the changed files: uncommitted work (`git status --porcelain`),
   plus, on a branch other than the default, what the branch adds on top of
   it (`git diff --name-only $(git merge-base HEAD <default>) HEAD`).
2. Map them to workspace packages (`apps/<x>`, `packages/<x>`), counting only
   source and config files (`.ts`, `.tsx`, `package.json`, `tsconfig*.json`),
   and keep the packages whose `package.json` has a `typecheck` script.
3. Typecheck only those packages through the monorepo tool (for example
   `turbo run typecheck --filter=./packages/<x> --output-logs=errors-only`),
   not their dependents: CI covers the rest. The tool's cache makes an
   unchanged package cost well under a second after its first pass.
4. Never block on tooling or time: no monorepo tool or no `node_modules`
   passes silently; wrap the run in `timeout` below the Stop hook's own limit
   (for example 100 seconds against 120) and pass on a timeout; pass when the
   output holds no type error (the tool failing to start is not the agent's
   problem). Block only on real type errors, printing the first 25 lines.
5. Offer a session switch-off through an environment variable.

### Contracts commands rely on

- `/execute` step 3: per-edit feedback arrives automatically — the command no longer instructs manual verification.
- `/execute` step 5: the Stop battery is unskippable — the command only adds the plan's project-specific validation commands.
- `/commit`: runs `pre-commit-scan.sh` and owns the warn-and-ask conversation.

Changes to any hook script go through the `workflow` skill and must update this section in the same change.

---

## 9. Subagent Layer (Scaled Compute)

Agent-heavy phases fan work out to subagents via the `Agent` tool. The main session keeps the judgment work (clarification, synthesis, decisions); subagents do isolated retrieval and independent verification. The exact prompt specs live in the command files — this section is the system-level contract.

### Roster

| Command | Subagent | Type | Purpose | Returns |
| ------- | -------- | ---- | ------- | ------- |
| `/plan-feature` | Codebase-patterns scout | `Explore` | Structure, similar implementations, conventions, integration points, anti-patterns | Report with file:line evidence + verbatim snippets |
| `/plan-feature` | External-research scout | `general-purpose` | Library versions, official docs with anchors, gotchas, breaking changes | Links + "verified facts" list |
| `/plan-feature` | Testing-patterns scout | `Explore` | Test framework, exemplar tests, runnable validation commands, `.claude/docs/` relevance | Exemplars with line refs + exact commands |
| `/execute` | Task verifier (one per task) | `Explore` | Independently confirms a task's VERIFY/DONE claims after its VALIDATE passes | `VERDICT: PASS` or `VERDICT: FAIL — <evidence>` |
| `/execute` | Observable-Truths verifier | `Explore` | Confirms every plan-level Observable Truth before the output report | Per-truth PASS/FAIL with evidence |
| `/execute-team` | Teammate agents (2–5) | agent-teams (experimental) | Parallel component builds against contract slices, exclusive file ownership | Contract-conformant components + cross-review notes |

### Design Rules

- **Parallelism is explicit:** concurrent subagents are spawned as multiple `Agent` calls in ONE message — prose that lists them as sequential steps serializes them.
- **Prompts are self-contained:** subagents see none of the parent conversation. Every prompt restates the feature, constraints, and the required report format.
- **Evidence, not vibes:** scout reports must carry file:line evidence; the main session spot-checks load-bearing claims before building on them.
- **Judgment stays home:** ambiguity clarification happens *before* the fan-out (scout work is wasted otherwise); synthesis and plan writing stay in the main session.
- **Scouts are read-only by contract:** every scout prompt explicitly forbids creating or modifying files — `general-purpose` scouts carry write tools, so the prompt is the guard. A scout's report is its only deliverable.
- **Type selection:** `Explore` for read-only research (fast; skips CLAUDE.md — tell it to read project rules when they matter); `general-purpose` when the task needs full tooling or project-rule context.
- **Verifiers report, never repair:** the builder stays the only writer. A verifier returns a verdict; the builder fixes and re-verifies. **Verdict gate:** Final Validation cannot start with outstanding or failed verdicts.
- **Hooks check conditions, verifiers check claims:** the Hook Layer (section 8) owns deterministic pass/fail (lint, typecheck, drift); verifiers own judgment about whether a task's claimed outcome actually holds. Neither replaces the other.
- **Light variants spawn no subagents by design:** `/hotfix`, `/chore`, and `/bug` are single-agent on purpose — weight-matching is the feature. (`/plan-bug` may spend at most one `Explore` scout, stated explicitly.)
- **Worktree lifecycle is never delegated:** `/execute-isolated` owns enter/exit/merge in the wrapping session — teammates and subagents never call `EnterWorktree`/`ExitWorktree` (subagents cannot call `ExitWorktree` at all). It adds no new subagent types of its own; it reuses whichever executor roster the plan recommends.

### The Integration Contracts Convention

Every plan produced by `/plan-feature` contains an `## INTEGRATION CONTRACTS` section. For multi-component features it is the authoritative interface definition and must meet this quality bar:

1. Interface URLs exact, **including trailing slashes**
2. Data shapes as **explicit JSON, not prose**, with flat-vs-nested envelopes called out
3. All event/streaming types documented with exact JSON
4. Error responses specified per failure mode (404 body, 422 body, ...)
5. State/storage semantics explicit (e.g., accumulated vs per-chunk)

Plus: component file-ownership boundaries (owns / must-not-touch) and a cross-cutting-concerns table where each concern has **exactly one owner**. Single-component plans state "Single-component feature — no cross-component contracts." explicitly. The consumer is any multi-component executor — the team-based executor is `/execute-team`, which reads this section, confirms completeness, and hands each teammate its contract slice; the section also sharpens single-agent execution.

Changes to scout/verifier prompt specs in command files go through the `workflow` skill and must update this section in the same change.

---

## 10. Coordination Layer (Cross-Session)

Multiple Claude Code sessions — one per terminal, each typically in its own git
worktree — coordinate through GitHub as a **shared blackboard**. `gh` always hits
the remote, so board Status, labels, and comments are visible from every worktree
by construction; the working trees stay isolated, the coordination state does not.

### Ownership claims

A **claim** is a dynamic `worktree:<name>` label on an issue, managed by
`.claude/scripts/claim-issue.sh`:

- **Claim identity:** the worktree slug (`worktree:level-5-coordination`), or
  `main` for the main checkout. At most one main-checkout execution session runs
  at a time — that is the operator's job, not the tooling's.
- **Claim at pickup:** every issue-linked executor (`/execute`, `/execute-team`,
  `/execute-isolated`, `/hotfix`, `/bug`) claims right after moving the item to
  "In Progress". Planning commands do **not** claim — plans are read-mostly and
  live in the main tree.
- **Visible everywhere free of charge:** claims are labels, so they arrive in
  `board-state.sh` output (issues *and* board items) with zero extra API calls.
- **Release happens at the ship step, where the work lands:**
  `close-issue.sh` releases the issue's claim whenever it runs, closed or not
  (so `/commit` on the default branch, `/merge`, `/ship`, and `/continue`'s
  reconcile when a PR has merged upstream). `/execute-isolated` ends with the claim **deliberately held** (the
  branch is committed but not landed — PR-parked branches keep their claim by
  design) and releases only on rollback/abandon. `release` also deletes the
  label object once no open issue carries it (self-cleaning — the taxonomy row
  in section 4 documents a *pattern*, not a fixed label set).

### Collision rule

GitHub has no compare-and-swap: two sessions *can* both "successfully" add a
claim. `claim-issue.sh` therefore re-reads the issue after writing; if more than
one `worktree:*` label is present, the **later writer backs off** (removes its
label, exits 3 with `CLAIM COLLISION`). The executor stops and the operator
routes the session elsewhere.

### Stale claims

Sessions die; worktrees get deleted without ceremony. A claim is **stale** when
its worktree is absent from `git worktree list` and the claim isn't `main`.
`/continue` and `/status` flag stale claims; only `/continue` may clear one
(`claim-issue.sh <N> release`) and **only with the user's consent** — never
silently take over claimed work.

---

## 11. Key Decisions and Rationale

### Why one project instead of multiple?

Views within a single project provide the same visual separation as multiple projects (Bugs view, Backlog view, Active Work view) without the downsides: no status sync issues, no duplicate field configuration, no maintenance overhead, unified filtering across all work.

### Why keep PRDs as files instead of moving them to issues?

PRDs are long-form holistic documents covering architecture, security, database schema, and cross-feature dependencies. They benefit from version control (git history), PR review process, and structured document format (TOC, headings). Issues lack edit history and struggle with long-form content.

### Why keep plan files instead of putting everything in issues?

Plan files contain code patterns with file:line references, import statements, validation commands, and implementation context that would be unwieldy in an issue body. They're the "how to build" guide that an execution agent needs for one-pass implementation. Issues track "what" and "status."

### Why use sub-issues instead of just labels?

Sub-issues provide automatic progress tracking (the Epic shows "11/21 complete"), hierarchy visualization in the project board, and structural relationships between work items. Labels only filter; they don't roll up progress.

---

## 12. Context Loading: 3-Tier System

This project uses progressive context disclosure to keep the context window focused on what matters for the current task.

### Tier 1: Global Rules (always loaded)

- **`CLAUDE.md`** at project root. Contains project overview, tech stack, structure, naming conventions, decision protocol, writing style, and scope enforcement. Kept under 200 lines.

### Tier 2: Path-Scoped Rules (auto-loaded when relevant files are touched)

- **`.claude/rules/*.md`** files with `paths:` frontmatter. Claude Code automatically loads these when the agent reads or edits files matching the path pattern. No manual action needed.

### Tier 3: On-Demand Reference (loaded explicitly when needed)

**Scout-friendly docs** (`.claude/docs/`): each file has a structured header (Purpose, When to use, Size). A sub-agent reads the header to determine relevance before loading the full document. This prevents wasting context on irrelevant material.

**Other Tier 3 resources:**

- **`.claude/PRD.md`** and supplemental PRDs for feature specs
- **`.agents/plans/*.md`** for implementation plans
- **`.claude/workflow.md`** for project management process

When working on a task, prefer reading only the relevant sections of Tier 3 docs rather than loading entire files. For `.claude/docs/`, read the header first and load the full doc only when the feature touches that area.

---

## 13. Changing This Workflow

Use the `/workflow` skill when modifying this system. It ensures all related pieces get updated together:

- This document (`.claude/workflow.md`)
- Slash commands in `.claude/commands/`
- Hooks (`.claude/settings.json`, `.claude/hooks/*.sh`)
- Plumbing scripts (`.claude/scripts/*.sh`: board-state, move-issue, create-issue, claim-issue, close-issue (logic in `close-issue.mjs`, tests in `close-issue.test.mjs`); the read-only drift checks `board-drift.mjs` with `board-drift.test.mjs`; the config helpers `project-env.sh` and `project-config.mjs`)
- CLAUDE.md rules
- GitHub Project fields, views, and automations
- Memory files

Never update one piece in isolation. A workflow change typically touches 2-4 of these components.

### Command frontmatter: quote anything YAML could misread

The `description:` line is what Claude matches a request against, so write it
around the phrases people actually type ("fix this bug", "ship it"), then say
what the command does. Frontmatter is YAML, so:

- **Never put `#` in an unquoted value.** A space followed by `#` starts a
  comment and silently cuts the text: `description: Plan issue #12 ...` ends
  after "issue". Write "issue N", or quote the whole value.
- **Quote values that start with `[`, `{`, `"` or contain `: `.** An
  unquoted `argument-hint: [path] [n]` is not valid YAML; write
  `argument-hint: "[path] [n]"`.
- Check after editing: `python3 -c "import yaml,sys; print(yaml.safe_load(open(sys.argv[1]).read().split('---')[1]))" .claude/commands/<name>.md`
  shows exactly what the parser sees.
