import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const privilegedEvents = new Set([
  "pull_request_target",
  "workflow_run",
  "issue_comment",
  "pull_request_review",
  "pull_request_review_comment",
  "discussion",
  "discussion_comment"
]);

function inspectWorkflowTriggers(source) {
  const lines = source.split("\n");
  const violations = [];
  const triggerIndex = lines.findIndex(line => /^(?:on|"on"|'on'):\s*(?:#.*)?$/.test(line));

  if (triggerIndex === -1) {
    return ["must declare workflow triggers in an explicit top-level on: mapping (inline shorthand is not accepted)."];
  }

  for (let index = triggerIndex + 1; index < lines.length; index++) {
    const line = lines[index];
    if (!line.trim() || /^\s*#/.test(line)) continue;
    if (/^[^\s#][^:]*:/.test(line)) break;

    const event = line.match(/^  (?:"([^"]+)"|'([^']+)'|([A-Za-z0-9_-]+)):\s*(?:#.*)?$/);
    if (!event) {
      violations.push("uses an unsupported or malformed trigger declaration at line " + (index + 1) +
        "; use explicit event mapping keys under on:.");
      continue;
    }

    const eventName = event[1] || event[2] || event[3];
    if (privilegedEvents.has(eventName)) {
      violations.push("uses privileged event trigger " + eventName +
        ", which requires a separate security review.");
    }
  }

  if (!lines.slice(triggerIndex + 1).some((line, offset) => {
    const absoluteIndex = triggerIndex + 1 + offset;
    return absoluteIndex < lines.length && /^  (?:[A-Za-z0-9_-]+|"[^"]+"|'[^']+'):\s*(?:#.*)?$/.test(line);
  })) {
    violations.push("must declare at least one explicit workflow event mapping under on:.");
  }

  return violations;
}

const triggerFixtures = [
  { source: "name: safe\non:\n  push:\n  pull_request:\njobs:\n", valid: true },
  { source: "on:\n  schedule:\n  workflow_dispatch:\n", valid: true },
  { source: "on:\n  workflow_run:\n", valid: false },
  { source: "on:\n  issue_comment:\n", valid: false },
  { source: "on:\n  pull_request_review:\n", valid: false },
  { source: "on:\n  discussion_comment:\n", valid: false },
  { source: "on:\n  'workflow_run':\n", valid: false },
  { source: "on: workflow_run\njobs:\n", valid: false },
  { source: "on: [push, workflow_run]\njobs:\n", valid: false },
  { source: "on: { workflow_run: {} }\njobs:\n", valid: false },
  { source: "on:\n  - workflow_run\njobs:\n", valid: false },
  { source: "name: missing triggers\njobs:\n", valid: false }
];

for (const fixture of triggerFixtures) {
  assert.equal(inspectWorkflowTriggers(fixture.source).length === 0, fixture.valid,
    "GitHub Actions trigger syntax self-test failed.");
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

  for (const issue of inspectWorkflowTriggers(source)) {
    violations.push(path + " " + issue);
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
  " checkout steps; explicit trigger mappings; no privileged event triggers).");
