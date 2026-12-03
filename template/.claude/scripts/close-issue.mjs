#!/usr/bin/env node
// close-issue.mjs: the one close sweep for an issue whose work has landed.
// Called through close-issue.sh by /merge, /ship, /commit (on the default
// branch) and /continue (PRs merged on GitHub); with --after-push once the
// default branch has been pushed, for issues that carry the close-after-push
// label.
//
//   close-issue.sh <N> <landing-sha> [--after-push] [--dry-run]
//
// The rule (workflow.md §5): an issue closes when its work lands on the local
// default branch. Optional exception: issues carrying CLOSE_AFTER_PUSH_LABEL
// (.claude/project.env; empty = no such label) stay open until the work is
// pushed, for issues whose close is visible to someone outside the repo
// (a client, a tracker that syncs). Without --after-push they only get the
// landing comment and a claim release.
//
// What it does, in order:
//   1. Comments the landing on the issue (skipped when it is already closed).
//   2. Closes each open sub-issue whose checklist is fully ticked. A sub-issue
//      with any unticked box, or no ticked box at all, stays open; type:ops
//      included, so operator work never closes on code landing alone.
//   3. Closes the issue itself only when every sub-issue is closed and its own
//      boxes are all ticked (a type:ops issue also needs at least one ticked).
//   4. Moves every closed issue to Done (move-issue.sh) and releases the
//      issue's worktree claim (claim-issue.sh), whether it closed or not:
//      the branch has landed, so the claim would only go stale.
//   5. Runs board-drift.mjs parents on everything it closed and prints the
//      parents and epics now left with no open children. Closing those is the
//      caller's call, with the user.
//
// Tick the criteria the work meets BEFORE running it: it reads the boxes, it
// never decides that a criterion is met. --dry-run reads everything and
// prints the writes it would make. No dependencies. Tests:
// node --test .claude/scripts/close-issue.test.mjs
import { execFileSync } from "node:child_process";
import { project } from "./project-config.mjs";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const { OWNER, REPO_NAME: REPO } = project; // from .claude/project.env
const SLUG = `${OWNER}/${REPO}`;
// Issues with this label close only after the push. Empty: no such label.
const HOLD = (project.CLOSE_AFTER_PUSH_LABEL ?? "").trim();
const OPS = "type:ops";
const HERE = dirname(fileURLToPath(import.meta.url));

// ---------- pure helpers (tested) ----------

const BOX = /^\s*[-*+]\s+\[([ xX])\]\s*(.*)$/gm;

// Checklist state of an issue body: the unticked lines and the ticked count.
export function boxes(body) {
  const open = [];
  let done = 0;
  for (const m of (body ?? "").matchAll(BOX)) {
    if (m[1] === " ") open.push(m[2].trim());
    else done++;
  }
  return { open, done };
}

const short = (sha) => sha.slice(0, 8);

// Whether a sub-issue can close now. Sub-issues carry the acceptance
// criteria, so one with no ticked box is never closed blind.
export function subVerdict(sub, { afterPush, holdLabel = HOLD }) {
  if (sub.state !== "OPEN") return { close: false, reason: "already closed" };
  if (holdLabel && sub.labels.includes(holdLabel) && !afterPush) return { close: false, reason: `${holdLabel}: closes after the push` };
  const b = boxes(sub.body);
  if (b.open.length) return { close: false, reason: `${b.open.length} unticked: ${b.open.slice(0, 3).join("; ")}` };
  if (!b.done) return { close: false, reason: sub.labels.includes(OPS) ? "type:ops with no ticked checklist" : "no ticked checklist" };
  return { close: true };
}

// The whole sweep as a list of steps. Nothing here talks to GitHub.
// issue: { number, title, state, labels[], body }
// subs:  [{ number, title, state, labels[], body }]
export function plan(issue, subs, { sha, afterPush = false, holdLabel = HOLD }) {
  const steps = [];
  const kept = [];
  const closed = [];
  const isHeld = Boolean(holdLabel) && issue.labels.includes(holdLabel);
  const claimed = issue.labels.some((l) => l.startsWith("worktree:"));
  const release = () => claimed && steps.push({ kind: "release", n: issue.number });

  if (isHeld && !afterPush && issue.state === "OPEN") {
    steps.push({ kind: "comment", n: issue.number,
      body: `Landed on the local default branch in ${short(sha)}. This issue closes once that is pushed.` });
    release();
    kept.push({ n: issue.number, reason: `${holdLabel}: closes after the push (close-issue.sh ${issue.number} <sha> --after-push)` });
    return { steps, closed, kept };
  }

  if (issue.state === "OPEN")
    steps.push({ kind: "comment", n: issue.number,
      body: afterPush ? `Pushed to the remote default branch in ${short(sha)}.` : `Landed on the default branch in ${short(sha)}.` });

  for (const s of subs) {
    if (s.state !== "OPEN") continue;
    const v = subVerdict(s, { afterPush, holdLabel });
    if (v.close) {
      steps.push({ kind: "close", n: s.number, comment: `All acceptance criteria met. Landed in ${short(sha)}.` });
      steps.push({ kind: "move", n: s.number });
      closed.push(s.number);
    } else kept.push({ n: s.number, reason: v.reason, sub: true });
  }

  if (issue.state === "OPEN") {
    const stillOpen = subs.filter((s) => s.state === "OPEN" && !closed.includes(s.number));
    const b = boxes(issue.body);
    let reason = null;
    if (stillOpen.length) reason = `sub-issues still open: ${stillOpen.map((s) => `#${s.number}`).join(", ")}`;
    else if (b.open.length) reason = `${b.open.length} unticked: ${b.open.slice(0, 3).join("; ")}`;
    else if (issue.labels.includes(OPS) && !b.done) reason = "type:ops with no ticked checklist";
    if (reason) kept.push({ n: issue.number, reason });
    else {
      steps.push({ kind: "close", n: issue.number,
        comment: subs.length ? `All sub-issues closed and Definition of Done met. Landed in ${short(sha)}.`
          : `All acceptance criteria met. Landed in ${short(sha)}.` });
      steps.push({ kind: "move", n: issue.number });
      closed.push(issue.number);
    }
  } else {
    // Closed already (a merged PR's "Closes #N"): GitHub never moves the board.
    steps.push({ kind: "move", n: issue.number });
  }
  release();
  return { steps, closed, kept };
}

export function parseArgs(argv) {
  const flags = new Set(argv.filter((a) => a.startsWith("--")));
  const pos = argv.filter((a) => !a.startsWith("--"));
  for (const f of flags) if (!["--after-push", "--dry-run"].includes(f)) throw new Error(`unknown flag ${f}`);
  const [n, sha] = pos;
  if (!/^\d+$/.test(n ?? "") || !/^[0-9a-f]{7,40}$/i.test(sha ?? "") || pos.length !== 2)
    throw new Error("usage: close-issue.sh <issue-number> <landing-sha> [--after-push] [--dry-run]");
  return { n: Number(n), sha, afterPush: flags.has("--after-push"), dryRun: flags.has("--dry-run") };
}

// ---------- gh plumbing ----------

function run(cmd, args, opts = {}) {
  return execFileSync(cmd, args, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024, ...opts });
}

function fetchIssue(n) {
  const q = `query($n:Int!){repository(owner:"${OWNER}",name:"${REPO}"){issue(number:$n){
    number title state body labels(first:30){nodes{name}}
    subIssues(first:100){nodes{number title state body labels(first:30){nodes{name}}}}}}}`;
  const data = JSON.parse(run("gh", ["api", "graphql", "-f", `query=${q}`, "-F", `n=${n}`]));
  const i = data.data.repository.issue;
  if (!i) throw new Error(`#${n} is not an issue`);
  const norm = (x) => ({ number: x.number, title: x.title, state: x.state, body: x.body, labels: x.labels.nodes.map((l) => l.name) });
  return { issue: norm(i), subs: i.subIssues.nodes.map(norm) };
}

function describe(step) {
  switch (step.kind) {
    case "comment": return `gh issue comment ${step.n} --body "${step.body}"`;
    case "close": return `gh issue close ${step.n} --comment "${step.comment}"`;
    case "move": return `move-issue.sh ${step.n} Done`;
    case "release": return `claim-issue.sh ${step.n} release`;
  }
}

function execute(step) {
  const opts = { stdio: ["ignore", "inherit", "inherit"] };
  switch (step.kind) {
    case "comment": return run("gh", ["issue", "comment", String(step.n), "--repo", SLUG, "--body", step.body], opts);
    case "close": return run("gh", ["issue", "close", String(step.n), "--repo", SLUG, "--comment", step.comment], opts);
    case "move": return run(join(HERE, "move-issue.sh"), [String(step.n), "Done"], opts);
    case "release": return run(join(HERE, "claim-issue.sh"), [String(step.n), "release"], opts);
  }
}

function main() {
  const a = parseArgs(process.argv.slice(2));
  const { issue, subs } = fetchIssue(a.n);
  const p = plan(issue, subs, a);
  console.log(`#${issue.number} ${issue.title} [${issue.state.toLowerCase()}], ${subs.length} sub-issue(s)${a.dryRun ? ", DRY RUN" : ""}`);
  for (const s of p.steps) {
    if (a.dryRun) console.log(`  would run: ${describe(s)}`);
    else execute(s);
  }
  console.log(`Closed: ${p.closed.length ? p.closed.map((n) => `#${n}`).join(", ") : "none"}`);
  for (const k of p.kept) console.log(`Left open: #${k.n}${k.sub ? " (sub-issue)" : ""}: ${k.reason}`);
  if (p.closed.length) {
    const args = [join(HERE, "board-drift.mjs"), "parents", "--issues", p.closed.join(",")];
    if (a.dryRun) console.log(`  would run: node ${args.join(" ")}`);
    else console.log(run("node", args).trimEnd());
  }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    main();
  } catch (e) {
    console.error(`close-issue: ${e.message}`);
    process.exit(1);
  }
}
