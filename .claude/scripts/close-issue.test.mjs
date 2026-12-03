import { test } from "node:test";
import assert from "node:assert/strict";
import { boxes, subVerdict, plan, parseArgs } from "./close-issue.mjs";

const HOLD = "source:client";

const SHA = "abcdef1234567890";
const issue = (o = {}) => ({ number: 100, title: "Feature", state: "OPEN", labels: [], body: "- [x] done", ...o });
const sub = (n, o = {}) => ({ number: n, title: `Task ${n}`, state: "OPEN", labels: [], body: "- [x] a\n- [x] b", ...o });
const kinds = (p) => p.steps.map((s) => `${s.kind}:${s.n}`);

test("boxes counts ticked and lists unticked lines, any bullet style", () => {
  const b = boxes("intro\n- [x] one\n  * [ ] two\n+ [X] three\n- [ ]   four  \nnot - [ ] a box");
  assert.deepEqual(b, { open: ["two", "four"], done: 2 });
  assert.deepEqual(boxes(null), { open: [], done: 0 });
});

test("a sub-issue closes only with every box ticked and at least one box", () => {
  assert.equal(subVerdict(sub(1), {}).close, true);
  assert.equal(subVerdict(sub(1, { body: "- [x] a\n- [ ] b" }), {}).close, false);
  assert.equal(subVerdict(sub(1, { body: "no checklist" }), {}).close, false);
  assert.equal(subVerdict(sub(1, { labels: ["type:ops"], body: "Run it in the dashboard" }), {}).close, false);
  assert.equal(subVerdict(sub(1, { labels: ["type:ops"], body: "- [x] pushed\n- [x] checked" }), {}).close, true);
});

test("plain landing: comment, close subs first, then the parent, Done each, release claim", () => {
  const p = plan(issue({ labels: ["worktree:x"] }), [sub(101), sub(102)], { sha: SHA });
  assert.deepEqual(kinds(p), ["comment:100", "close:101", "move:101", "close:102", "move:102", "close:100", "move:100", "release:100"]);
  assert.deepEqual(p.closed, [101, 102, 100]);
  assert.match(p.steps[0].body, /Landed on the default branch in abcdef12\./);
});

test("an open type:ops sub-issue keeps the parent open; the claim is still released", () => {
  const p = plan(issue({ labels: ["worktree:x"] }), [sub(101), sub(102, { labels: ["type:ops"], body: "- [ ] release" })], { sha: SHA });
  assert.deepEqual(kinds(p), ["comment:100", "close:101", "move:101", "release:100"]);
  assert.deepEqual(p.kept.map((k) => k.n), [102, 100]);
  assert.match(p.kept[1].reason, /#102/);
});

test("a parent with unticked boxes stays open, no claim means no release", () => {
  const p = plan(issue({ body: "- [x] a\n- [ ] docs" }), [], { sha: SHA });
  assert.deepEqual(kinds(p), ["comment:100"]);
  assert.match(p.kept[0].reason, /docs/);
});

test("an issue with no checklist and no sub-issues closes (the caller named it)", () => {
  assert.deepEqual(kinds(plan(issue({ body: "Bug: x is broken" }), [], { sha: SHA })), ["comment:100", "close:100", "move:100"]);
});

test("no close-after-push label configured: a labelled issue closes like any other", () => {
  const p = plan(issue({ labels: ["source:client"] }), [], { sha: SHA, holdLabel: "" });
  assert.deepEqual(kinds(p), ["comment:100", "close:100", "move:100"]);
  assert.match(p.steps[0].body, /Landed on the default branch in abcdef12\./);
});

test("close-after-push label without --after-push: comment and release only", () => {
  const p = plan(issue({ labels: [HOLD, "worktree:x"] }), [sub(101)], { sha: SHA, holdLabel: HOLD });
  assert.deepEqual(kinds(p), ["comment:100", "release:100"]);
  assert.match(p.steps[0].body, /closes once that is pushed/);
  assert.equal(p.closed.length, 0);
});

test("close-after-push label with --after-push closes like any other", () => {
  const p = plan(issue({ labels: [HOLD] }), [], { sha: SHA, afterPush: true, holdLabel: HOLD });
  assert.deepEqual(kinds(p), ["comment:100", "close:100", "move:100"]);
  assert.match(p.steps[0].body, /Pushed to the remote/);
});

test("a held sub-issue under a plain parent waits for the push and keeps the parent open", () => {
  const p = plan(issue(), [sub(101, { labels: [HOLD] })], { sha: SHA, holdLabel: HOLD });
  assert.deepEqual(kinds(p), ["comment:100"]);
  assert.deepEqual(p.kept.map((k) => k.n), [101, 100]);
});

test("already closed (a merged PR's Closes #N): no comment, still sweeps subs and moves to Done", () => {
  const p = plan(issue({ state: "CLOSED" }), [sub(101), sub(102, { state: "CLOSED" })], { sha: SHA });
  assert.deepEqual(kinds(p), ["close:101", "move:101", "move:100"]);
});

test("a held issue already closed is not reported as waiting; it just goes to Done", () => {
  const p = plan(issue({ state: "CLOSED", labels: [HOLD] }), [], { sha: SHA, holdLabel: HOLD });
  assert.deepEqual(kinds(p), ["move:100"]);
  assert.equal(p.kept.length, 0);
});

test("parseArgs takes number, sha and the two flags only", () => {
  assert.deepEqual(parseArgs(["12", "abc1234", "--dry-run"]), { n: 12, sha: "abc1234", afterPush: false, dryRun: true });
  assert.equal(parseArgs(["12", "abc1234", "--after-push"]).afterPush, true);
  assert.throws(() => parseArgs(["12"]));
  assert.throws(() => parseArgs(["12", "not-a-sha"]));
  assert.throws(() => parseArgs(["12", "abc1234", "--force"]));
});
