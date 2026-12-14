import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const privilegedEventPattern = /^\\s*(?:workflow_run|issue_comment|pull_request_review|pull_request_review_comment|discussion|discussion_comment)\s*:/m;
const privilegedEventFixtures = [
  { source: "on:\n  push:\n  pull_request:\n", rejected: false },
  { source: "on:\n  schedule:\n  workflow_dispatch:\n", rejected: false },
  { source: "on:\n  workflow_run:\n", rejected: true },
  { source: "on:\n  issue_comment:\n", rejected: true },
  { source: "on:\n  pull_request_review:\n", rejected: true },
  { source: "on:\n  discussion_comment:\n", rejected: true }
];
for (const fixture of privilegedEventFixtures) {
  assert.equal(privilegedEventPattern.test(fixture.source), fixture.rejected,
    "Privileged GitHub Actions event trigger self-test failed.");
}

const workflowRoot = ".github/workflows";
const workflowFiles = readdirSync(workflowRoot)
  .filter(name => /\.ya?ml$/i.test(name))
  .sort();

let checkoutCount = 0;
const violations = [];

for (const file of workflowFiles) {
  const path = join(workflowRoot, file);
  const lines = readFileSync(path, "utf8").split("\n");
  const source = lines.join("\n");

  if (/^\s*pull_request_target\s*:/m.test(source)) {
    violations.push(path + " uses pull_request_target, which requires a separate privileged-event security review.");
  }

  if (privilegedEventPattern.test(source)) {
    violations.push(path + " uses a privileged event trigger that requires a separate security review.");
  }

  for (let index = 0; index < lines.length; index++) {
    const match = lines[index].match(/^(\s*)-?\s*uses:\s*actions\/checkout@([^\s#]+)(?:\s+#.*)?$/i);
    if (!match) continue;

    checkoutCount++;
    const indent = match[1].length;
    const stepIndent = indent;
    let end = index + 1;
    while (end < lines.length) {
      const line = lines[end];
      if (line.trim() && (line.match(/^ */)[0].length <= stepIndent) && /^\s*-\s/.test(line)) break;
      end++;
    }

    const step = lines.slice(index + 1, end).join("\n");
    if (!/^\s*with:\s*$/m.test(step) ||
        !/^\s{1,}persist-credentials:\s*false\s*(?:#.*)?$/m.test(step)) {
      violations.push(path + ":" + (index + 1) +
        " must set persist-credentials: false for actions/checkout.");
    }
  }
}

assert.ok(workflowFiles.length > 0, "No GitHub Actions workflow files were found.");
assert.ok(checkoutCount > 0, "No actions/checkout steps were found; audit cannot silently pass an empty workflow set.");
assert.deepEqual(violations, [],
  "GitHub Actions workflow trust-boundary violations were found.\n" + violations.join("\n"));

console.log("GitHub Actions workflow trust-boundary audit passed (" +
  workflowFiles.length + " workflows; " + checkoutCount +
  " checkout steps; no privileged event triggers).");
