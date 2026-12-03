// project-config.mjs: the repo, owner and board ids from .claude/project.env,
// for the Node workflow scripts. The defaults below are the fallback when the
// file is missing or a key is absent. Keep them equal to the file.
// /init-project fills the {{...}} values.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const DEFAULTS = {
  REPO: "{{REPO_OWNER}}/{{REPO_NAME}}",
  OWNER: "{{REPO_OWNER}}",
  REPO_NAME: "{{REPO_NAME}}",
  PROJECT_NUMBER: "{{PROJECT_NUMBER}}",
  PROJECT_ID: "{{PROJECT_ID}}",
  CLOSE_AFTER_PUSH_LABEL: "",
  PROTECTED_BRANCHES: "main,master",
  RELEASE_BRANCHES: "",
};

export function parseEnv(text) {
  const out = {};
  for (const line of text.split("\n")) {
    const m = line.match(/^\s*([A-Z_][A-Z0-9_]*)=(.*)$/);
    if (m) out[m[1]] = m[2].trim();
  }
  return out;
}

function load() {
  try {
    const file = join(dirname(fileURLToPath(import.meta.url)), "..", "project.env");
    return { ...DEFAULTS, ...parseEnv(readFileSync(file, "utf8")) };
  } catch {
    return { ...DEFAULTS };
  }
}

export const project = load();
