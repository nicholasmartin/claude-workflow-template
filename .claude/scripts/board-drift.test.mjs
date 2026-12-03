import { test } from "node:test";
import assert from "node:assert/strict";
import { titleTokens, similarity, grade, issueRefs, parseLog, emptyParents, isWorkCommit } from "./board-drift.mjs";

test("titleTokens drops issue refs, prefixes, stop words", () => {
  assert.deepEqual(
    [...titleTokens("Ops: check the live checkout page on staging (#833)")].sort(),
    ["check", "checkout", "live", "page", "staging"],
  );
  assert.deepEqual([...titleTokens("[Bug] settings: dropdown stuck")].sort(), ["dropdown", "settings", "stuck"]);
});

test("identical titles grade strong", () => {
  const t = "Payment webhooks drive instant updates (poll stays as the safety net)";
  assert.equal(grade(similarity(t, t)), "strong");
});

test("same work in other words grades weak or strong, unrelated grades null", () => {
  const a = "Portal: customer documents per site (menus, house rules, fact sheets, floor plans)";
  const b = "Customer documents tab in the portal (menus, floor plans)";
  assert.ok(grade(similarity(a, b)));
  assert.equal(grade(similarity(a, "Webhook handler reads less per event (database I/O)")), null);
});

test("two shared words never grade", () => {
  assert.equal(grade(similarity("Reports booking filter", "Reports booking export")), null);
});

test("issueRefs takes 3+ digit refs only", () => {
  assert.deepEqual([...issueRefs("fix(#1086): x (#933, #922) step #1 of 3")].sort(), [1086, 922, 933]);
});

test("parseLog splits records and collects refs from subject and body", () => {
  const raw = "abc\x1f2026-11-20T10:00:00+08:00\x1ffeat: x (#1089)\x1fCloses #988\n\x1e" +
    "def\x1f2026-11-19T10:00:00+08:00\x1fchore: y\x1f\x1e";
  const r = parseLog(raw);
  assert.equal(r.length, 2);
  assert.deepEqual([...r[0].refs].sort(), [1089, 988]);
  assert.equal(r[1].refs.size, 0);
});

test("emptyParents: open with all children closed only", () => {
  const d = [
    { number: 1, state: "OPEN", subs: [{ state: "CLOSED" }, { state: "CLOSED" }] },
    { number: 2, state: "OPEN", subs: [{ state: "CLOSED" }, { state: "OPEN" }] },
    { number: 3, state: "OPEN", subs: [] },
    { number: 4, state: "CLOSED", subs: [{ state: "CLOSED" }] },
  ];
  assert.deepEqual(emptyParents(d).map((x) => x.number), [1]);
});

test("isWorkCommit: code commits and merges only", () => {
  assert.ok(isWorkCommit("feat(#1086): open requests count"));
  assert.ok(isWorkCommit("fix(backend): x (#933)"));
  assert.ok(isWorkCommit("Merge branch 'feat/757-block-release-on-create': y"));
  assert.ok(!isWorkCommit("docs(changelog): 2026-11-05 entry"));
  assert.ok(!isWorkCommit("chore(scripts): generators survive (#534 S9.4)"));
});
