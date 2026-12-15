import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const workflowRoot = ".github/workflows";
const workflowFiles = readdirSync(workflowRoot).filter(name => /\.ya?ml$/i.test(name)).sort();
assert.ok(workflowFiles.length > 0, "GitHub Actions workflows must exist.");

const issues = [];
const workflowData = [];

for (const file of workflowFiles) {
  const path = join(workflowRoot, file);
  const source = readFileSync(path, "utf8");
  const lines = source.split("\n");
  const hasPullRequest = /^\s{2}pull_request:\s*$/m.test(source);
  const hasPullRequestTarget = /^\s{2}pull_request_target\s*:/m.test(source);

  if (!/^permissions:\s*$/m.test(source) && !/^permissions:\s*\{\s*\}\s*$/m.test(source)) {
    issues.push(path + " must declare explicit workflow-level token permissions.");
  }
  if (hasPullRequestTarget) {
    issues.push(path + " must not use the privileged pull_request_target event.");
  }
  if (/^\s*permissions:\s*(?:write-all|read-all)\s*$/m.test(source)) {
    issues.push(path + " must not use broad read-all/write-all token permissions.");
  }

  for (let index = 0; index < lines.length; index++) {
    const line = lines[index];
    const action = line.match(/^\s+uses:\s*([^\s#]+)(?:\s+#.*)?$/);
    if (action && !/@[a-f0-9]{40}$/i.test(action[1])) {
      issues.push(path + ":" + (index + 1) + " action reference must be pinned to a full 40-character commit SHA.");
    }

    if (/^\s+uses:\s*actions\/checkout@/.test(line)) {
      const stepBlock = lines.slice(index + 1, Math.min(lines.length, index + 9)).join("\n");
      if (!/^\s+with:\s*\n(?:.*\n){0,5}\s+persist-credentials:\s*false\s*$/m.test(stepBlock)) {
        issues.push(path + ":" + (index + 1) + " checkout must disable persisted Git credentials.");
      }
    }
  }

  if (hasPullRequest) {
    const jobsStart = lines.findIndex(line => /^jobs:\s*$/.test(line));
    const jobs = jobsStart < 0 ? [] : lines.slice(jobsStart + 1);
    const jobBlocks = [];
    let current = null;
    for (const line of jobs) {
      const job = line.match(/^  ([A-Za-z0-9_-]+):\s*$/);
      if (job) {
        if (current) jobBlocks.push(current);
        current = { name: job[1], lines: [line] };
      } else if (current) {
        current.lines.push(line);
      }
    }
    if (current) jobBlocks.push(current);

    for (const job of jobBlocks) {
      const permissions = job.lines.filter(line => /^\s{4,}[^\s][^:]*:\s*write\s*$/.test(line));
      if (permissions.length && file !== "codeql.yml") {
        issues.push(path + ":" + job.name + " must not grant write permissions to pull-request code.");
      }
      if (file === "codeql.yml" && permissions.some(line => !/security-events:\s*write/.test(line))) {
        issues.push(path + ":" + job.name + " has an unexpected write permission on pull requests.");
      }
    }
  }

  workflowData.push({ file, hasPullRequest, usesCount: lines.filter(line => /^\s+uses:/.test(line)).length });
}

// CodeQL needs security-events:write to publish same-repository findings. Fork PRs
// must skip SARIF upload while the action SHA and all other workflow permissions
// remain pinned/restricted.
const codeql = readFileSync(join(workflowRoot, "codeql.yml"), "utf8");
assert.ok(codeql.includes("github.event.pull_request.head.repo.full_name == github.repository"),
  "CodeQL must distinguish same-repository PRs from fork PRs.");
assert.ok(codeql.includes("upload: ${{ github.event_name != 'pull_request' || github.event.pull_request.head.repo.full_name == github.repository }}"),
  "CodeQL SARIF upload must be disabled for fork pull requests.");

const fixtures = [
  { source: "  uses: actions/checkout@0123456789abcdef0123456789abcdef01234567", valid: true },
  { source: "  uses: actions/checkout@v4", valid: false },
  { source: "  uses: actions/checkout@0123456789abcdef0123456789abcdef0123456", valid: false }
];
for (const fixture of fixtures) {
  const match = fixture.source.match(/^\s+uses:\s*([^\s#]+)$/);
  const valid = Boolean(match && /@[a-f0-9]{40}$/i.test(match[1]));
  assert.equal(valid, fixture.valid, "Action SHA pinning self-test failed.");
}

assert.deepEqual(issues, [], "GitHub Actions supply-chain boundary violations found:\n" + issues.join("\n"));
console.log("GitHub Actions supply-chain and permissions audit passed (" +
  workflowData.length + " workflows, " +
  workflowData.reduce((total, workflow) => total + workflow.usesCount, 0) +
  " pinned action references; explicit permissions; credential persistence disabled; fork-safe CodeQL upload).");
