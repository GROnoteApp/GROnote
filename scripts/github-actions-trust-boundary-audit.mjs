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
  const triggerIndices = lines.flatMap((line, index) => /^(?:on|"on"|'on'):\s*(?:#.*)?$/.test(line) ? [index] : []);

  if (triggerIndices.length !== 1) {
    return ["must declare exactly one top-level on: mapping (inline shorthand and duplicate keys are not accepted)."];
  }
  const triggerIndex = triggerIndices[0];

  let eventCount = 0;
  const seenEvents = new Set();
  for (let index = triggerIndex + 1; index < lines.length; index++) {
    const line = lines[index];
    if (!line.trim() || /^\s*#/.test(line)) continue;
    if (/^[^\s#][^:]*:/.test(line)) break;
    if (line.match(/^ */)[0].length > 2) continue;

    const event = line.match(/^  (?:"([^"]+)"|'([^']+)'|([A-Za-z0-9_-]+)):\s*.*$/);
    if (!event) {
      violations.push("uses an unsupported or malformed trigger declaration at line " + (index + 1) +
        "; use explicit event mapping keys under on:.");
      continue;
    }

    const eventName = event[1] || event[2] || event[3];
    if (seenEvents.has(eventName)) {
      violations.push("declares duplicate workflow event key " + eventName + ".");
    }
    seenEvents.add(eventName);
    eventCount++;
    if (privilegedEvents.has(eventName)) {
      violations.push("uses privileged event trigger " + eventName +
        ", which requires a separate security review.");
    }
  }

  if (eventCount === 0) {
    violations.push("must declare at least one explicit workflow event mapping under on:.");
  }

  return violations;
}

const triggerFixtures = [
  { source: "name: safe\non:\n  push:\n  pull_request:\njobs:\n", valid: true },
  { source: "on:\n  schedule:\n  workflow_dispatch:\n", valid: true },
  { source: "on:\n  push:\n  \"on\":\n  workflow_run:\n", valid: false },
  { source: "on:\n  push:\n  \"push\":\n", valid: false },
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


function parseIndentedKey(line) {
  const match = line.match(/^(\s*)(?:"([^"]+)"|'([^']+)'|([A-Za-z0-9_-]+)):\s*(.*?)\s*$/);
  if (!match) return null;
  let value = match[5].trim();
  if ((value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))) value = value.slice(1, -1);
  return { indent: match[1].length, key: match[2] ?? match[3] ?? match[4], value };
}

function checkoutCredentialsDisabled(stepLines, stepIndent) {
  const withEntries = stepLines.map((line, index) => ({ ...parseIndentedKey(line), index }))
    .filter(entry => entry?.indent === stepIndent + 2 && entry.key === "with");
  if (withEntries.length !== 1 || withEntries[0].value !== "") return false;
  const inputs = [];
  for (let index = withEntries[0].index + 1; index < stepLines.length; index++) {
    const line = stepLines[index];
    if (!line.trim() || /^\s*#/.test(line)) continue;
    const entry = parseIndentedKey(line);
    if (!entry) continue;
    if (entry.indent <= stepIndent + 2) break;
    if (entry.indent === stepIndent + 4 && entry.key === "persist-credentials") inputs.push(entry);
  }
  return inputs.length === 1 && inputs[0].value === "false";
}

function parseCheckoutUsesLine(line) {
  const match = line.match(/^(\s*)-?\s*(?:"uses"|'uses'|uses):\s*(?:"(actions\/checkout@[^"]+)"|'(actions\/checkout@[^']+)'|(actions\/checkout@[^\s#]+))(?:\s+#.*)?$/i);
  return match ? { indent: match[1].length, reference: match[2] ?? match[3] ?? match[4] } : null;
}

const checkoutFixtures = [
  { line: "      - uses: actions/checkout@0123456789012345678901234567890123456789", expected: true },
  { line: '      - "uses": "actions/checkout@0123456789012345678901234567890123456789"', expected: true },
  { line: "      - 'uses': 'actions/checkout@0123456789012345678901234567890123456789'", expected: true },
  { line: "      - run: actions/checkout@0123456789012345678901234567890123456789", expected: false }
];
for (const fixture of checkoutFixtures) {
  assert.equal(parseCheckoutUsesLine(fixture.line) !== null, fixture.expected,
    "Quoted or unquoted actions/checkout uses-key fixture failed.");
}


const credentialFixtures = [
  { lines: ["        with:", "          persist-credentials: false"], valid: true },
  { lines: ['        "with":', '          "persist-credentials": "false"'], valid: true },
  { lines: ["        env:", "          persist-credentials: false", "        with:"], valid: false },
  { lines: ["        with:", "          SAFE: true", "          nested:", "            persist-credentials: false"], valid: false },
  { lines: ["        with:", "          persist-credentials: true"], valid: false },
  { lines: ["        with:", "          persist-credentials: false", "        'with':", "          persist-credentials: false"], valid: false },
  { lines: ["        run: |", "          persist-credentials: false", "        with:"], valid: false },
  { lines: ["        with:", "          persist-credentials: false", "        env:", "          SAFE: true"], valid: true }
];
for (const fixture of credentialFixtures) {
  assert.equal(checkoutCredentialsDisabled(fixture.lines, 6), fixture.valid,
    "Checkout credential mapping scope fixture failed at fixture " + credentialFixtures.indexOf(fixture) + ".");
}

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
    const match = parseCheckoutUsesLine(lines[index]);
    if (!match) continue;

    checkoutCount++;
    const indent = match.indent;
    const stepIndent = indent;
    let end = index + 1;
    while (end < lines.length) {
      const line = lines[end];
      if (line.trim() && (line.match(/^ */)[0].length <= stepIndent) && /^\s*-\s/.test(line)) break;
      end++;
    }

    const stepLines = lines.slice(index + 1, end);
    if (!checkoutCredentialsDisabled(stepLines, stepIndent)) {
      violations.push(path + ":" + (index + 1) +
        " must set persist-credentials: false exactly once as a direct input under checkout's with mapping.");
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
