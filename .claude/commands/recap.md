---
description: Explain the work in plain English at a 15-year-old reading level - "explain in plain English", "explain it simply", "what did we build", "what did we just do", "what does this mean". Read-only
argument-hint: "[optional scope: this session, this branch, an issue number, or a file or area]"
---

# Recap: Plain-English Explainer

## Scope

$ARGUMENTS

Empty means **this session's work** — everything done since the conversation started, or since the last commit if the session is short.

## What this command is for

The user has been reading technical output for a while and wants to step back and
understand what actually happened. They are smart but they are not holding the
codebase in their head. The goal is that they finish reading with **70-80% of the
picture**: what problem was being solved, what got built, what changed, what is
still open, and what comes next.

This is an EXPLAINING command. It is read-only. It never edits code, never
commits, never touches the board, never starts new work.

## Step 1: Gather what happened (auto)

Recent commits and the current diff:
!`git log --oneline -12; echo "--- status"; git status --short; echo "--- branch vs main"; git diff --stat main...HEAD 2>/dev/null | tail -30; echo "--- uncommitted"; git diff --stat | tail -30`

Then, as needed for the scope asked for:

- The issue, if the work is tied to one: `gh issue view <n> --json title,body`.
- The conversation itself — what was tried, what was rejected, what surprised us.
  Much of the WHY lives here and nowhere else, so do not skip it in favour of
  the diff.

## Step 2: Write the explanation

### The rules, and they matter more than the structure

1. **Assume a bright 15-year-old.** They understand "a list", "a database", "a
   website". They do not know what a validator, a cursor, an index, an upsert, a
   mutation, an internal action or a tri-state is. Either avoid the word or
   explain it inline the first time in six words or fewer.

2. **No file paths, no line numbers, no function names, no code blocks.** If a
   thing needs naming, name it in words: "the job that fetches orders", not
   `fillOrders` in `backyouOrders.ts`. The user can ask for specifics after.

3. **Lead with the problem, not the solution.** Every section should make it
   obvious why anyone bothered. "The dashboard reads a spreadsheet someone
   updates by hand" lands; "we added a mirror table" does not.

4. **Use a concrete comparison when a concept is genuinely abstract**, but only
   one per idea and never a strained one. A plain sentence beats a bad metaphor.

5. **Say what was hard and why.** The interesting part is usually the constraint
   that forced the design — the thing that only breaks once a month, the API that
   lies, the limit nobody expected. That is what makes the work make sense.

6. **Be honest about gaps.** Anything skipped, deferred, assumed, or known to be
   incomplete gets said plainly, in its own short section. Never let a recap read
   as more finished than the work is. If tests failed or something is unverified,
   that goes in.

7. **Numbers are the good kind of detail.** "10,878 requests, about three hours"
   and "19 new tests" are concrete and land. Percentages and counts survive the
   translation to plain English; type signatures do not.

8. **Normal prose, always.** If a compressed or terse output style is active in
   this session, it does NOT apply to this command's output — the whole point is
   comfortable reading. Full sentences, articles, connecting words.

9. **Length: enough and no more.** A small change is three paragraphs. A big
   session is roughly 400-700 words. Never pad to look thorough.

### The structure

Adapt it, do not fill it in mechanically. Drop any heading with nothing real
under it.

- **The big picture** — one short paragraph on what this project or area is for,
  so the rest has somewhere to sit. Skip if the session obviously continues a
  topic already well established in the conversation.
- **Where we were before today** — two or three sentences of what already
  existed, so the new work is a delta rather than a mystery.
- **What we just built** — the heart of it. What it does and why it had to work
  that way. Bullets are fine; each bullet is a full sentence or two, not a
  fragment.
- **What was tricky** — the constraints, the surprises, the things the system
  being integrated with does badly. Often the most useful section.
- **What's still open or was deliberately left out** — gaps, deferrals,
  assumptions, anything unverified. Always present if any of it is true.
- **What's next** — the immediate next step, in one or two sentences.

## Step 3: Offer the follow-up

End with ONE short line offering to go deeper on any part of it. Do not list
options, do not ask a multi-part question, do not start the next piece of work.
