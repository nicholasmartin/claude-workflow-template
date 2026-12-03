#!/usr/bin/env node
// board-drift.mjs: read-only checks that catch board drift before it piles up.
// It never writes to GitHub. Commands act on what it prints.
//
//   node .claude/scripts/board-drift.mjs sweep --range <from>..<to> [--json]
//       After a push or a release: what a range of commits leaves open
//       (referenced issues, their open type:ops children, ops issues naming
//       them, parents now left with no open children).
//   node .claude/scripts/board-drift.mjs dupes --title "..." [--json]
//       create-issue.sh: open issues and issues closed in the last 60 days
//       with a similar title. Exit 3 when a strong match exists.
//   node .claude/scripts/board-drift.mjs parents --issues 12,34 [--json]
//       close-issue.sh: open parents of these issues whose sub-issues are
//       now all closed.
//   node .claude/scripts/board-drift.mjs nightly [--json]
//       The full drift report, by hand or on a schedule.
//
// No dependencies (gh and git only, no jq). Tests:
// node --test .claude/scripts/board-drift.test.mjs
import { execFileSync } from "node:child_process";
import { project } from "./project-config.mjs";
import { pathToFileURL } from "node:url";

const { OWNER, REPO_NAME: REPO } = project; // from .claude/project.env
const SLUG = `${OWNER}/${REPO}`;
const PROJECT = project.PROJECT_NUMBER;
const DAY = 86_400_000;

// The remote default branch (origin/HEAD), "main" when it cannot be read.
function defaultBranch() {
  try {
    return run("git", ["symbolic-ref", "--short", "refs/remotes/origin/HEAD"], { stdio: ["ignore", "pipe", "ignore"] })
      .trim().replace(/^origin\//, "") || "main";
  } catch {
    return "main";
  }
}

// ---------- pure helpers (tested) ----------

const STOP = new Set(
  "a an the and or of to in on for at by with from into is are be it its as".split(" ")
    .concat("ops task bug fix feat polish tweak epic new add make".split(" ")),
);

export function titleTokens(title) {
  return new Set(
    title
      .toLowerCase()
      .replace(/\(#\d+\)/g, " ")
      .replace(/#\d+/g, " ")
      .replace(/^\s*\[[^\]]*\]\s*/, " ")
      .replace(/[^a-z0-9]+/g, " ")
      .split(" ")
      .filter((w) => w.length > 1 && !STOP.has(w)),
  );
}

export function similarity(a, b) {
  const A = titleTokens(a);
  const B = titleTokens(b);
  if (!A.size || !B.size) return { score: 0, shared: 0 };
  let shared = 0;
  for (const w of A) if (B.has(w)) shared++;
  return { score: (2 * shared) / (A.size + B.size), shared };
}

// Strong = almost certainly the same work. Weak = worth a look.
export function grade({ score, shared }) {
  if (score >= 0.75 && shared >= 3) return "strong";
  if (score >= 0.5 && shared >= 3) return "weak";
  return null;
}

// Issue numbers referenced as #N in commit text. 3+ digits avoids "#1 of 3".
export function issueRefs(text) {
  const out = new Set();
  for (const m of text.matchAll(/#(\d{3,5})\b/g)) out.add(Number(m[1]));
  return out;
}

// Parse `git log --format=%H%x1f%cI%x1f%s%x1f%b%x1e`.
export function parseLog(raw) {
  return raw
    .split("\x1e")
    .map((r) => r.trim())
    .filter(Boolean)
    .map((r) => {
      const [sha, date, subject, body = ""] = r.split("\x1f");
      return { sha, date, subject, refs: issueRefs(`${subject}\n${body}`) };
    });
}

export const isOps = (issue) => issue.labels.includes("type:ops");

// A commit that ships code: feat/fix/perf/refactor, or a branch merge.
// docs, chore and changelog commits mention issue numbers in passing.
export function isWorkCommit(subject) {
  return /^(feat|fix|perf|refactor)(\([^)]*\))?!?:/.test(subject) || /^Merge branch /.test(subject);
}

// A parent is "left empty" when it is open, has sub-issues, and all are closed.
export function emptyParents(details) {
  return details.filter(
    (d) => d.state === "OPEN" && d.subs.length > 0 && d.subs.every((s) => s.state === "CLOSED"),
  );
}

// ---------- gh / git plumbing ----------

function run(cmd, args, opts = {}) {
  return execFileSync(cmd, args, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024, ...opts });
}
const gh = (args) => JSON.parse(run("gh", args));

function git(args) {
  return run("git", args);
}

function fetchQuietly() {
  try {
    run("git", ["fetch", "-q", "origin"], { stdio: ["ignore", "ignore", "ignore"] });
  } catch {
    /* offline: work from what we have */
  }
}

function openIssues() {
  return gh(["issue", "list", "--repo", SLUG, "--state", "open", "--limit", "1000",
    "--json", "number,title,labels,updatedAt,createdAt"])
    .map((i) => ({ ...i, labels: i.labels.map((l) => l.name), state: "OPEN" }));
}

function closedSince(days) {
  const since = new Date(Date.now() - days * DAY).toISOString().slice(0, 10);
  return gh(["issue", "list", "--repo", SLUG, "--state", "closed", "--limit", "1000",
    "--search", `closed:>=${since}`, "--json", "number,title,labels,closedAt"])
    .map((i) => ({ ...i, labels: i.labels.map((l) => l.name), state: "CLOSED" }));
}

const DETAIL = `number title state updatedAt labels(first:20){nodes{name}}
  parent{number title state}
  subIssues(first:100){nodes{number title state labels(first:10){nodes{name}}}}`;

// Batched issue details: parent, sub-issues, labels. 40 aliases per query.
function details(numbers) {
  const out = [];
  const list = [...new Set(numbers)];
  for (let i = 0; i < list.length; i += 40) {
    const chunk = list.slice(i, i + 40);
    const body = chunk.map((n) => `i${n}: issue(number:${n}){${DETAIL}}`).join("\n");
    const q = `query{repository(owner:"${OWNER}",name:"${REPO}"){${body}}}`;
    const data = gh(["api", "graphql", "-f", `query=${q}`]).data.repository;
    for (const v of Object.values(data)) {
      if (!v) continue; // a PR number or a deleted issue
      out.push({
        number: v.number,
        title: v.title,
        state: v.state,
        updatedAt: v.updatedAt,
        labels: v.labels.nodes.map((l) => l.name),
        parent: v.parent,
        subs: v.subIssues.nodes.map((s) => ({ ...s, labels: s.labels.nodes.map((l) => l.name) })),
      });
    }
  }
  return out;
}

function boardStatus() {
  const items = gh(["project", "item-list", PROJECT, "--owner", "@me", "--format", "json", "--limit", "3000"]).items;
  const m = new Map();
  for (const it of items) if (it.content?.number) m.set(it.content.number, it.status ?? "(none)");
  return m;
}

function log(range, extra = []) {
  return parseLog(git(["log", ...extra, "--format=%H%x1f%cI%x1f%s%x1f%b%x1e", ...(range ? [range] : [])]));
}

// ---------- modes ----------

function sweep(range) {
  fetchQuietly();
  const commits = log(range);
  const refs = new Set(commits.flatMap((c) => [...c.refs]));
  const d = details([...refs]);
  const byNum = new Map(d.map((x) => [x.number, x]));

  const stillOpen = d.filter((x) => x.state === "OPEN");
  const opsChildren = d.flatMap((x) =>
    x.subs.filter((s) => s.state === "OPEN" && s.labels.includes("type:ops")).map((s) => ({ ...s, parent: x.number })),
  );
  const open = openIssues();
  const named = open.filter(
    (o) => isOps(o) && !byNum.has(o.number) && [...issueRefs(o.title)].some((n) => refs.has(n)),
  );
  const parentNums = d.filter((x) => x.parent?.state === "OPEN").map((x) => x.parent.number);
  const parents = emptyParents(details(parentNums));
  return { range, commits: commits.length, referenced: refs.size, stillOpen, opsChildren, opsNamingThem: named, emptyParents: parents };
}

function dupes(title) {
  const pool = [...openIssues(), ...closedSince(60)];
  const hits = pool
    .map((i) => ({ ...i, ...similarity(title, i.title) }))
    .map((i) => ({ ...i, grade: grade(i) }))
    .filter((i) => i.grade)
    .sort((a, b) => b.score - a.score)
    .slice(0, 8);
  return { title, hits, strong: hits.some((h) => h.grade === "strong") };
}

function parents(nums) {
  const d = details(nums);
  const parentNums = d.filter((x) => x.parent?.state === "OPEN").map((x) => x.parent.number);
  return { emptyParents: emptyParents(details(parentNums)) };
}

function nightly() {
  fetchQuietly();
  const now = Date.now();
  const open = openIssues();
  const openNums = new Set(open.map((o) => o.number));
  const board = boardStatus();
  const mainLog = log(`origin/${defaultBranch()}`, ["--since=60.days"]);
  const allLog = log(null, ["--all", "--since=14.days"]);

  const lastTouch = new Map(); // issue -> newest commit date on any branch
  for (const c of [...allLog, ...mainLog])
    for (const n of c.refs) if (!lastTouch.has(n) || lastTouch.get(n) < c.date) lastTouch.set(n, c.date);

  const ageDays = (iso) => (iso ? Math.floor((now - Date.parse(iso)) / DAY) : Infinity);

  const staleInProgress = open
    .filter((o) => board.get(o.number) === "In Progress")
    .map((o) => ({ ...o, commitAge: ageDays(lastTouch.get(o.number)), updateAge: ageDays(o.updatedAt) }))
    .filter((o) => o.commitAge > 5 && o.updateAge > 5);

  const d = details([...openNums]);
  const parentsLeft = emptyParents(d);
  const hasOpenChild = new Set(d.filter((x) => x.subs.some((s) => s.state === "OPEN")).map((x) => x.number));

  // Open issues a shipping commit on the default branch names, newer than the issue's last
  // update. Parents with open children are open on purpose and skipped.
  const namedOnMain = new Map();
  for (const c of mainLog)
    if (isWorkCommit(c.subject))
      for (const n of c.refs) if (openNums.has(n) && !namedOnMain.has(n)) namedOnMain.set(n, c);
  const openButMerged = open
    .filter((o) => namedOnMain.has(o.number) && !isOps(o) && !hasOpenChild.has(o.number))
    .filter((o) => Date.parse(namedOnMain.get(o.number).date) >= Date.parse(o.updatedAt) - 7 * DAY)
    .map((o) => ({ ...o, commit: namedOnMain.get(o.number) }));

  const staleOps = open.filter((o) => isOps(o) && ageDays(o.updatedAt) > 14);

  const closedNotDone = [...board.entries()]
    .filter(([n, s]) => !openNums.has(n) && s !== "Done")
    .map(([number, status]) => ({ number, status }));
  const openDone = open.filter((o) => board.get(o.number) === "Done");

  const pairs = [];
  for (let i = 0; i < open.length; i++)
    for (let j = i + 1; j < open.length; j++) {
      const s = similarity(open[i].title, open[j].title);
      if (grade(s) === "strong") pairs.push({ a: open[i], b: open[j], score: s.score });
    }

  return { open: open.length, staleInProgress, openButMerged, staleOps, parentsLeft, closedNotDone, openDone, duplicates: pairs };
}

// ---------- output ----------

const line = (i) => `  #${i.number} ${i.title}`;

function print(mode, r) {
  const out = [];
  const section = (head, rows, fmt = line) => {
    out.push(`${head} (${rows.length})`);
    for (const x of rows) out.push(fmt(x));
    if (!rows.length) out.push("  none");
    out.push("");
  };
  if (mode === "sweep") {
    out.push(`Release sweep ${r.range}: ${r.commits} commits, ${r.referenced} issues referenced`, "");
    section("Referenced issues still open", r.stillOpen);
    section("Open type:ops children of referenced issues", r.opsChildren, (x) => `  #${x.number} ${x.title}  (child of #${x.parent})`);
    section("Open ops issues naming a released issue", r.opsNamingThem);
    section("Parents now left with no open children", r.emptyParents);
  } else if (mode === "dupes") {
    if (!r.hits.length) out.push("No similar issues.");
    for (const h of r.hits)
      out.push(`  ${h.grade.padEnd(6)} ${h.score.toFixed(2)}  #${h.number} [${h.state.toLowerCase()}] ${h.title}`);
  } else if (mode === "parents") {
    section("Parents now left with no open children", r.emptyParents);
  } else if (mode === "nightly") {
    out.push(`Board drift check: ${r.open} open issues`, "");
    section("In Progress, no commit or update for 5+ days", r.staleInProgress,
      (x) => `  #${x.number} ${x.title}  (commit ${x.commitAge === Infinity ? "none" : `${x.commitAge}d`}, update ${x.updateAge}d)`);
    section("Open, but a feat/fix/merge on the default branch names it (last 60 days)", r.openButMerged,
      (x) => `  #${x.number} ${x.title}  (${x.commit.sha.slice(0, 8)} ${x.commit.date.slice(0, 10)}: ${x.commit.subject.slice(0, 70)})`);
    section("Ops issues untouched for 14+ days", r.staleOps);
    section("Parents with every child closed", r.parentsLeft);
    section("Closed, board not Done", r.closedNotDone, (x) => `  #${x.number} (board: ${x.status})`);
    section("Open, board says Done", r.openDone);
    section("Likely duplicates among open issues", r.duplicates,
      (p) => `  #${p.a.number} ~ #${p.b.number} (${p.score.toFixed(2)}): ${p.a.title} | ${p.b.title}`);
  }
  console.log(out.join("\n").trimEnd());
}

function arg(name) {
  const i = process.argv.indexOf(name);
  return i > 0 ? process.argv[i + 1] : undefined;
}

function main() {
  const mode = process.argv[2];
  const json = process.argv.includes("--json");
  let r;
  if (mode === "sweep") {
    const range = arg("--range");
    if (!range) throw new Error("sweep needs --range <from>..<to>");
    r = sweep(range);
  } else if (mode === "dupes") {
    const title = arg("--title");
    if (!title) throw new Error('dupes needs --title "..."');
    r = dupes(title);
  } else if (mode === "parents") {
    const nums = (arg("--issues") ?? "").split(",").map(Number).filter(Boolean);
    if (!nums.length) throw new Error("parents needs --issues 12,34");
    r = parents(nums);
  } else if (mode === "nightly") {
    r = nightly();
  } else {
    console.error("usage: board-drift.mjs <sweep --range A..B | dupes --title T | parents --issues N,M | nightly> [--json]");
    process.exit(1);
  }
  if (json) console.log(JSON.stringify(r, null, 2));
  else print(mode, r);
  if (mode === "dupes" && r.strong) process.exit(3);
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    main();
  } catch (e) {
    console.error(`board-drift: ${e.message}`);
    process.exit(1);
  }
}
