import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const workflowPath = ".github/workflows/generate-pwa-icon.yml";
const workflow = readFileSync(workflowPath, "utf8");
function yamlEntry(line) {
  const match = line.match(/^(\s*)(?:"([^"]+)"|'([^']+)'|([A-Za-z0-9_-]+)):\s*(.*?)\s*$/);
  if (!match) return null;
  let value = match[5].replace(/\s+#.*$/, "").trim();
  if ((value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))) value = value.slice(1, -1);
  return { indent: match[1].length, key: match[2] ?? match[3] ?? match[4], value };
}

function valuesAt(source, indent, key) {
  return source.split("\n").map(yamlEntry)
    .filter(item => item?.indent === indent && item.key === key)
    .map(item => item.value);
}

function mappingBlock(lines, start, indent) {
  let end = start + 1;
  while (end < lines.length) {
    if (lines[end].trim() && !/^\s*#/.test(lines[end]) &&
        lines[end].match(/^ */)[0].length < indent) break;
    end++;
  }
  return lines.slice(start, end).join("\n");
}

function jobBlock(name) {
  const lines = workflow.split("\n");
  const starts = lines.flatMap((line, index) => {
    const item = yamlEntry(line);
    return item?.indent === 2 && item.key === name && item.value === "" ? [index] : [];
  });
  assert.equal(starts.length, 1, "PWA icon workflow must retain exactly one " + name + " job.");
  return mappingBlock(lines, starts[0], 4);
}

const quotedKeyFixtures = [
  { line: "  'render-icon':", indent: 2, key: "render-icon", value: "" },
  { line: '    "permissions":', indent: 4, key: "permissions", value: "" },
  { line: "      'contents': write", indent: 6, key: "contents", value: "write" }
];
for (const fixture of quotedKeyFixtures) {
  const parsed = yamlEntry(fixture.line);
  assert.deepEqual(parsed, { indent: fixture.indent, key: fixture.key, value: fixture.value });
}

const render = jobBlock("render-icon");
const commit = jobBlock("commit-icon");

const eventLines = workflow.split("\n");
const onIndexes = eventLines.flatMap((line, index) => {
  const item = yamlEntry(line);
  return item?.indent === 0 && item.key === "on" && item.value === "" ? [index] : [];
});
assert.equal(onIndexes.length, 1, "PWA icon workflow must declare exactly one event mapping.");
const events = mappingBlock(eventLines, onIndexes[0], 2);
assert.equal(valuesAt(events, 2, "push").length, 1, "PWA icon automation must retain one push trigger.");
assert.equal(valuesAt(events, 2, "workflow_dispatch").length, 1, "PWA icon automation must retain manual dispatch.");
const pushIndexes = events.split("\n").flatMap((line, index) => {
  const item = yamlEntry(line);
  return item?.indent === 2 && item.key === "push" ? [index] : [];
});
const pushBlock = mappingBlock(events.split("\n"), pushIndexes[0], 4);
assert.deepEqual(valuesAt(pushBlock, 4, "branches"), ["[main]"],
  "PWA icon automation must run only from pushes to the protected main branch.");
assert.equal(valuesAt(events, 2, "pull_request").length + valuesAt(events, 2, "pull_request_target").length, 0,
  "PWA icon automation must not execute on pull-request code.");
assert.deepEqual(valuesAt(render, 4, "if"), ["github.ref == 'refs/heads/main'"],
  "The render job must be restricted to main.");
assert.deepEqual(valuesAt(commit, 4, "if"), ["github.ref == 'refs/heads/main'"],
  "The write-capable commit job must be restricted to main.");
assert.deepEqual(valuesAt(commit, 4, "needs"), ["render-icon"],
  "The write-capable job must depend on successful rendering.");
assert.deepEqual(valuesAt(render, 6, "contents"), ["read"],
  "The render job must remain read-only.");
assert.deepEqual(valuesAt(commit, 6, "contents"), ["write"],
  "Only the generated-icon commit job may receive contents write.");
assert.equal(valuesAt(render, 6, "contents").includes("write"), false,
  "The render job must never receive repository write permission.");
assert.deepEqual(valuesAt(workflow, 0, "permissions"), ["{}"],
  "The workflow token must be empty by default.");
assert.equal(valuesAt(workflow, 10, "persist-credentials").length, 2,
  "Both checkout steps must disable persisted Git credentials.");
assert.equal(valuesAt(workflow, 10, "persist-credentials").every(value => value === "false"), true,
  "Checkout must not persist Git credentials.");
assert.match(workflow, /name: gronote-generated-icon[\s\S]*?if-no-files-found: error[\s\S]*?retention-days: 1/,
  "The generated icon must use a named, short-lived artifact and fail if missing.");
assert.equal(valuesAt(commit, 10, "GH_TOKEN").length, 1,
  "The repository token must be scoped to the final commit step.");
assert.deepEqual(valuesAt(commit, 10, "GH_TOKEN"), ["${{ secrets.GITHUB_TOKEN }}"],
  "The commit step must receive the expected repository token.");
assert.match(commit, /git add -- gronote-app-icon-192\.png/,
  "The automation must stage only the generated PNG, never broad repository changes.");
assert.match(commit, /git diff --cached --quiet/,
  "The automation must avoid empty commits.");
assert.match(commit, /git -c "http\.extraheader=AUTHORIZATION: basic \$TOKEN_B64" push origin "HEAD:\$\{GITHUB_REF_NAME\}"/,
  "The push must use the scoped token and explicit current branch destination.");
assert.doesNotMatch(commit, /(?:^|\n)\s*git add (?:--all|-A|\.)\s*(?:\n|$)/,
  "The automation must not stage arbitrary workspace files.");

console.log("GitHub Actions PWA icon automation boundary audit passed (main-only trigger, read-only render, isolated write permission, short-lived artifact, and single-file commit).");
