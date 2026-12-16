import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const workflowPath = ".github/workflows/generate-pwa-icon.yml";
const workflow = readFileSync(workflowPath, "utf8");

function jobBlock(name) {
  const lines = workflow.split("\n");
  const start = lines.findIndex(line => line === "  " + name + ":");
  assert.notEqual(start, -1, "PWA icon workflow must retain the " + name + " job.");
  let end = start + 1;
  while (end < lines.length && !/^  [A-Za-z0-9_-]+:\s*$/.test(lines[end])) end++;
  return lines.slice(start, end).join("\n");
}

const render = jobBlock("render-icon");
const commit = jobBlock("commit-icon");

assert.match(workflow, /^on:\n  push:\n    branches: \[main\]/m,
  "PWA icon automation must run only from pushes to the protected main branch.");
assert.doesNotMatch(workflow, /^  pull_request(?:_target)?:/m,
  "PWA icon automation must not execute on pull-request code.");
assert.match(render, /^    if: github\.ref == 'refs\/heads\/main'$/m,
  "The render job must be restricted to main.");
assert.match(commit, /^    if: github\.ref == 'refs\/heads\/main'$/m,
  "The write-capable commit job must be restricted to main.");
assert.match(commit, /^    needs: render-icon$/m,
  "The write-capable job must depend on successful rendering.");
assert.match(render, /^      contents: read$/m,
  "The render job must remain read-only.");
assert.match(commit, /^      contents: write$/m,
  "Only the generated-icon commit job may receive contents write.");
assert.doesNotMatch(render, /^      contents: write$/m,
  "The render job must never receive repository write permission.");
assert.match(workflow, /^permissions: \{\}$/m,
  "The workflow token must be empty by default.");
assert.match(workflow, /persist-credentials: false/g,
  "Checkout must not persist Git credentials.");
assert.match(workflow, /name: gronote-generated-icon[\s\S]*?if-no-files-found: error[\s\S]*?retention-days: 1/,
  "The generated icon must use a named, short-lived artifact and fail if missing.");
assert.match(commit, /name: Commit generated icon[\s\S]*?GH_TOKEN: \$\{\{ secrets\.GITHUB_TOKEN \}\}/,
  "The repository token must be scoped to the final commit step.");
assert.match(commit, /git add -- gronote-app-icon-192\.png/,
  "The automation must stage only the generated PNG, never broad repository changes.");
assert.match(commit, /git diff --cached --quiet/,
  "The automation must avoid empty commits.");
assert.match(commit, /git -c "http\.extraheader=AUTHORIZATION: basic \$TOKEN_B64" push origin "HEAD:\$\{GITHUB_REF_NAME\}"/,
  "The push must use the scoped token and explicit current branch destination.");
assert.doesNotMatch(commit, /(?:^|\n)\s*git add (?:--all|-A|\.)\s*(?:\n|$)/,
  "The automation must not stage arbitrary workspace files.");

console.log("GitHub Actions PWA icon automation boundary audit passed (main-only trigger, read-only render, isolated write permission, short-lived artifact, and single-file commit).");
