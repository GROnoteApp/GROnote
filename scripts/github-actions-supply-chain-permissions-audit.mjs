import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

function parseMappingLine(line) {
  const match = line.match(/^(\s*)(?:-\s*)?(?:"([^"]+)"|'([^']+)'|([A-Za-z0-9_-]+)):\s*(.*?)\s*$/);
  if (!match) return null;
  let value = match[5];
  if ((value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))) value = value.slice(1, -1);
  else value = value.replace(/\s+#.*$/, "").trim();
  return { indent: match[1].length, key: match[2] ?? match[3] ?? match[4], value };
}

function actionReference(line) {
  const entry = parseMappingLine(line);
  if (!entry || entry.key !== "uses" || !line.trimStart().startsWith("-") &&
      !/^\s+/.test(line)) return null;
  return entry.value;
}

function hasDirectKey(lines, indent, key) {
  return lines.some(line => {
    const entry = parseMappingLine(line);
    return entry?.indent === indent && entry.key === key;
  });
}

const workflowRoot = ".github/workflows";
const workflowFiles = readdirSync(workflowRoot).filter(name => /\.ya?ml$/i.test(name)).sort();
assert.ok(workflowFiles.length > 0, "GitHub Actions workflows must exist.");

const issues = [];
const workflowData = [];

for (const file of workflowFiles) {
  const path = join(workflowRoot, file);
  const source = readFileSync(path, "utf8");
  const lines = source.split("\n");
  const rootEntries = lines.map(parseMappingLine).filter(entry => entry?.indent === 0);
  const triggerLines = lines.map(parseMappingLine);
  const hasPullRequest = triggerLines.some(entry => entry?.indent === 2 && entry.key === "pull_request");
  const hasPullRequestTarget = triggerLines.some(entry => entry?.indent === 2 && entry.key === "pull_request_target");

  const rootPermissions = rootEntries.filter(entry => entry.key === "permissions");
  if (rootPermissions.length !== 1 ||
      (rootPermissions[0].value !== "" && rootPermissions[0].value !== "{}")) {
    issues.push(path + " must declare exactly one explicit workflow-level token permissions mapping.");
  }
  if (hasPullRequestTarget) {
    issues.push(path + " must not use the privileged pull_request_target event.");
  }
  if (lines.some(line => {
    const entry = parseMappingLine(line);
    return entry?.key === "permissions" && /^(?:write-all|read-all)$/.test(entry.value);
  })) {
    issues.push(path + " must not use broad read-all/write-all token permissions.");
  }

  let usesCount = 0;
  for (let index = 0; index < lines.length; index++) {
    const reference = actionReference(lines[index]);
    if (!reference) continue;
    usesCount++;
    if (!/@[a-f0-9]{40}$/i.test(reference)) {
      issues.push(path + ":" + (index + 1) + " action reference must be pinned to a full 40-character commit SHA.");
    }

    if (/^actions\/checkout@/i.test(reference)) {
      const stepIndent = parseMappingLine(lines[index]).indent;
      let stepStart = index;
      while (stepStart > 0) {
        const previous = lines[stepStart - 1];
        if (previous.trim() && previous.match(/^ */)[0].length < stepIndent) break;
        stepStart--;
      }
      let stepEnd = index + 1;
      while (stepEnd < lines.length) {
        const current = lines[stepEnd];
        if (current.trim() && current.match(/^ */)[0].length < stepIndent) break;
        if (/^\s{0,8}-\s/.test(current) && current.match(/^ */)[0].length <= stepIndent - 2) break;
        stepEnd++;
      }
      const stepLines = lines.slice(stepStart, stepEnd);
      const withIndex = stepLines.findIndex(line => {
        const entry = parseMappingLine(line);
        return entry?.key === "with";
      });
      const persist = withIndex < 0 ? null : stepLines.slice(withIndex + 1)
        .map(parseMappingLine).find(entry => entry?.key === "persist-credentials");
      if (!persist || persist.value !== "false") {
        issues.push(path + ":" + (index + 1) + " checkout must disable persisted Git credentials.");
      }
    }
  }

  if (hasPullRequest) {
    const jobsIndices = lines.flatMap((line, index) => {
      const entry = parseMappingLine(line);
      return entry?.indent === 0 && entry.key === "jobs" && entry.value === "" ? [index] : [];
    });
    const jobBlocks = [];
    if (jobsIndices.length !== 1) {
      issues.push(path + " must declare exactly one top-level jobs mapping.");
    } else {
      let current = null;
      for (const line of lines.slice(jobsIndices[0] + 1)) {
        const entry = parseMappingLine(line);
        if (entry && entry.indent === 2 && entry.value === "") {
          if (current) jobBlocks.push(current);
          current = { name: entry.key, lines: [line] };
        } else if (current) {
          current.lines.push(line);
        }
      }
      if (current) jobBlocks.push(current);
    }

    for (const job of jobBlocks) {
      const permissions = job.lines.map(parseMappingLine).filter(entry =>
        entry && entry.indent >= 6 && entry.value === "write");
      if (permissions.length && file !== "codeql.yml") {
        issues.push(path + ":" + job.name + " must not grant write permissions to pull-request code.");
      }
      if (file === "codeql.yml" && permissions.some(entry => entry.key !== "security-events")) {
        issues.push(path + ":" + job.name + " has an unexpected write permission on pull requests.");
      }
    }
  }

  workflowData.push({ file, hasPullRequest, usesCount });
}

// CodeQL needs security-events:write to publish same-repository findings. Fork PRs
// must skip SARIF upload while the action SHA and all other workflow permissions
// remain pinned/restricted.
const codeql = readFileSync(join(workflowRoot, "codeql.yml"), "utf8");
assert.ok(codeql.includes("github.event.pull_request.head.repo.full_name == github.repository"),
  "CodeQL must distinguish same-repository PRs from fork PRs.");
assert.ok(codeql.includes("upload: \u0024{{ github.event_name != 'pull_request' || github.event.pull_request.head.repo.full_name == github.repository }}"),
  "CodeQL SARIF upload must be disabled for fork pull requests.");

const fixtures = [
  { source: "  uses: actions/checkout@0123456789abcdef0123456789abcdef01234567", valid: true },
  { source: "  uses: actions/checkout@v4", valid: false },
  { source: "  uses: actions/checkout@0123456789abcdef0123456789abcdef0123456", valid: false },
  { source: '  "uses": "actions/checkout@0123456789abcdef0123456789abcdef01234567"', valid: true },
  { source: "  'uses': 'actions/checkout@0123456789abcdef0123456789abcdef01234567'", valid: true },
  { source: "  uses: actions/checkout@0123456789abcdef0123456789abcdef01234567 # v7.0.1", valid: true },
  { source: '  "uses": "actions/checkout@v4"', valid: false }
];
for (const fixture of fixtures) {
  const reference = actionReference(fixture.source);
  const valid = Boolean(reference && /@[a-f0-9]{40}$/i.test(reference));
  assert.equal(valid, fixture.valid, "Quoted action SHA pinning self-test failed.");
}

assert.deepEqual(issues, [], "GitHub Actions supply-chain boundary violations found:\n" + issues.join("\n"));
console.log("GitHub Actions supply-chain and permissions audit passed (" +
  workflowData.length + " workflows, " +
  workflowData.reduce((total, workflow) => total + workflow.usesCount, 0) +
  " pinned action references; explicit permissions; credential persistence disabled; fork-safe CodeQL upload).");
