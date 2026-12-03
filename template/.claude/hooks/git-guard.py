#!/usr/bin/env python3
"""PreToolUse guard on Bash for git commands. Blocks (exit 2, reason on stderr):

1. A commit that would carry a secret. Before any `git commit`, it scans what
   the commit could include: the added lines of every tracked change, staged
   or not, and every new file git does not ignore (so `git add -A && git
   commit` in one command is covered too). Only patterns that are almost never
   anything but a credential, plus `.env` files other than `.env.example`.
2. A force push; any push that writes or deletes a release branch; deleting
   a protected branch on the remote. Branch names come from
   .claude/project.env:
     PROTECTED_BRANCHES  never deleted on the remote (default: main,master)
     RELEASE_BRANCHES    never pushed to from a session at all, e.g. a
                         `production` branch that only a release script
                         outside this tool publishes (default: none)

Overrides, for the user only, set in the session's environment:
  WORKFLOW_SECRET_SCAN=0   skip the secret scan (a proven false positive)
  WORKFLOW_PUSH_GUARD=0    skip the push rules
Never blocks on its own failure: unreadable input or a git error passes.
"""
import json
import os
import re
import shlex
import subprocess
import sys

# Patterns that are almost never anything but a credential. Add a project's
# own vendor formats here when it has them.
SECRET_PATTERNS = [
    ("private key", re.compile(r"-----BEGIN [A-Z ]*PRIVATE KEY-----")),
    ("sk_live/sk_test secret key", re.compile(r"\bsk_(live|test)_[A-Za-z0-9]{20,}")),
    ("GitHub token", re.compile(r"\b(gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{40,})")),
    ("Anthropic key", re.compile(r"\bsk-ant-[A-Za-z0-9_-]{20,}")),
    ("OpenAI key", re.compile(r"\bsk-(proj-)?[A-Za-z0-9_-]{40,}")),
    ("AWS access key", re.compile(r"\bAKIA[0-9A-Z]{16}\b")),
    ("Google API key", re.compile(r"\bAIza[0-9A-Za-z_-]{35}\b")),
    ("Slack token", re.compile(r"\bxox[abprs]-[A-Za-z0-9-]{10,}")),
    ("PostHog personal key", re.compile(r"\bphx_[A-Za-z0-9]{30,}")),
]
# Paths whose matches are known not to be secrets: this file's own patterns
# and a gitleaks config. Add a project's vendored specs here, never real code.
ALLOWED_PATHS = re.compile(r"(^|/)\.gitleaks\.toml$|(^|/)\.claude/hooks/git-guard\.py$")
# Exact values that look like credentials but are published for everyone
# (a vendor's documented demo token, for example). Empty by default.
PUBLIC_VALUES: set[str] = set()
FAKE = re.compile(r"fake|example|dummy|placeholder|not-a-secret|redacted|x{6,}", re.I)
MAX_FILE = 1_000_000


def block(message: str) -> None:
    print(message, file=sys.stderr)
    sys.exit(2)


def git(cwd: str, *args: str) -> str:
    return subprocess.run(["git", *args], cwd=cwd, capture_output=True, text=True, timeout=20, check=True).stdout


def project_setting(cwd: str, key: str, default: str) -> list[str]:
    """A comma-separated setting from .claude/project.env, as a list."""
    roots = [os.environ.get("CLAUDE_PROJECT_DIR", "")]
    try:
        roots.append(git(cwd, "rev-parse", "--show-toplevel").strip())
    except (subprocess.SubprocessError, OSError):
        pass
    value = default
    for root in roots:
        path = os.path.join(root, ".claude", "project.env") if root else ""
        if path and os.path.isfile(path):
            with open(path, encoding="utf-8") as fh:
                for line in fh:
                    m = re.match(r"^\s*([A-Z_][A-Z0-9_]*)=(.*)$", line)
                    if m and m.group(1) == key:
                        value = m.group(2).strip()
            break
    return [b.strip() for b in value.split(",") if b.strip()]


def segments(command: str) -> list[list[str]]:
    """The command split into simple commands at ; && || | and newlines."""
    out: list[list[str]] = []
    for part in re.split(r"&&|\|\||[;|\n]", command):
        try:
            words = shlex.split(part)
        except ValueError:
            words = part.split()
        if words:
            out.append(words)
    return out


def git_call(words: list[str]) -> tuple[str | None, str | None, list[str]]:
    """For `git [-C dir] [opts] <sub> args`: (dir, sub, args). Not git: (None, None, [])."""
    while words and re.match(r"^[A-Z_]+=", words[0]):
        words = words[1:]
    if not words or os.path.basename(words[0]) != "git":
        return None, None, []
    i, where = 1, None
    while i < len(words) and words[i].startswith("-"):
        if words[i] == "-C" and i + 1 < len(words):
            where = words[i + 1]
            i += 2
        elif words[i] in ("-c", "--git-dir", "--work-tree") and i + 1 < len(words):
            i += 2
        else:
            i += 1
    if i >= len(words):
        return where, None, []
    return where, words[i], words[i + 1 :]


def check_push(cwd: str, args: list[str]) -> None:
    if os.environ.get("WORKFLOW_PUSH_GUARD", "1") == "0":
        return
    protected = project_setting(cwd, "PROTECTED_BRANCHES", "main,master")
    release = project_setting(cwd, "RELEASE_BRANCHES", "")
    flags = [a for a in args if a.startswith("-")]
    refs = [a for a in args if not a.startswith("-")][1:]  # after the remote
    if any(f in ("-f", "--force") or f.startswith("--force-with-lease") or f == "--force-if-includes" for f in flags) or any(r.startswith("+") for r in refs):
        block("Blocked: force push. Nothing in this repo is force-pushed. Push normally, or ask the user.")
    deleting = "--delete" in flags or "-d" in flags
    for r in refs:
        dest = r.split(":", 1)[1] if ":" in r else r
        dest = dest.lstrip("+").removeprefix("refs/heads/")
        if dest in release:
            block(f"Blocked: pushing to {dest}. It is a release branch (RELEASE_BRANCHES in .claude/project.env), published only by the release process.")
        if (deleting or r.startswith(":")) and dest in protected + release:
            block(f"Blocked: deleting {dest} on the remote (PROTECTED_BRANCHES in .claude/project.env).")


def candidate_text(cwd: str) -> list[tuple[str, str]]:
    """(path, text) pairs a commit from here could include."""
    out: list[tuple[str, str]] = []
    diff = git(cwd, "diff", "HEAD", "--no-color", "--unified=0", "--no-ext-diff")
    path = None
    added: dict[str, list[str]] = {}
    for line in diff.splitlines():
        if line.startswith("+++ "):
            path = line[6:] if line.startswith("+++ b/") else None
        elif line.startswith("+") and path:
            added.setdefault(path, []).append(line[1:])
    out.extend((p, "\n".join(lines)) for p, lines in added.items())
    root = git(cwd, "rev-parse", "--show-toplevel").strip()
    for rel in git(cwd, "ls-files", "--others", "--exclude-standard", "--full-name", ":/").splitlines():
        full = os.path.join(root, rel)
        try:
            if os.path.getsize(full) > MAX_FILE:
                continue
            with open(full, "rb") as fh:
                data = fh.read()
        except OSError:
            continue
        if b"\0" in data[:4096]:
            continue
        out.append((rel, data.decode("utf-8", "replace")))
    return out


def check_commit(cwd: str) -> None:
    if os.environ.get("WORKFLOW_SECRET_SCAN", "1") == "0":
        return
    found: list[str] = []
    for path, text in candidate_text(cwd):
        name = os.path.basename(path)
        if name.startswith(".env") and name != ".env.example":
            found.append(f"{path}: an env file")
            continue
        if ALLOWED_PATHS.search(path):
            continue
        for n, line in enumerate(text.splitlines(), 1):
            for label, rx in SECRET_PATTERNS:
                m = rx.search(line)
                if m and m.group(0) not in PUBLIC_VALUES and not FAKE.search(line):
                    found.append(f"{path}: {label} ({m.group(0)[:10]}…)")
                    break
    if found:
        block(
            "Blocked: this commit would include what looks like a secret:\n- "
            + "\n- ".join(sorted(set(found))[:15])
            + "\nTake it out (or add the file to .gitignore) and commit again. A real secret that was ever written to a"
            " file in the repo must also be rotated. If the user confirms a false positive, they can allow the commit"
            " with WORKFLOW_SECRET_SCAN=0."
        )


def main() -> None:
    try:
        event = json.load(sys.stdin)
    except Exception:
        return
    if event.get("tool_name") != "Bash":
        return
    command = (event.get("tool_input") or {}).get("command") or ""
    if "git" not in command:
        return
    cwd = event.get("cwd") or os.getcwd()
    for words in segments(command):
        if words[0] == "cd" and len(words) > 1:
            cwd = os.path.normpath(os.path.join(cwd, os.path.expanduser(words[1])))
            continue
        where, sub, args = git_call(words)
        if sub is None:
            continue
        here = os.path.normpath(os.path.join(cwd, os.path.expanduser(where))) if where else cwd
        if sub == "push":
            check_push(here, args)
        elif sub == "commit":
            try:
                check_commit(here)
            except (subprocess.SubprocessError, OSError):
                pass


if __name__ == "__main__":
    main()
