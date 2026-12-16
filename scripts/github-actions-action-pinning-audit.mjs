import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const workflowRoot = ".github/workflows";
const workflowFiles = readdirSync(workflowRoot)
  .filter(name => /\.ya?ml$/i.test(name))
  .sort();

const approvedLocalActionPattern = /^\.\/[A-Za-z0-9._/-]+$/;
const immutableActionReferencePattern = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+(?:\/[A-Za-z0-9_.-]+)?@[a-f0-9]{40}$/i;
const immutableDockerReferencePattern = /^docker:\/\/[^\s@]+@sha256:[a-f0-9]{64}$/i;

function parseUsesLine(line) {
  const match = line.match(/^\\s*-?\\s*(?:"uses"|'uses'|uses):\\s*(?:"([^"]+)"|'([^']+)'|([^\\s#]+))(?:\\s+#.*)?$/);
  return match ? (match[1] ?? match[2] ?? match[3]) : null;
}

const usesFixtures = [
  { line: "  - uses: actions/checkout@v4", reference: "actions/checkout@v4" },
  { line: '  - "uses": "actions/checkout@0123456789012345678901234567890123456789"', reference: "actions/checkout@0123456789012345678901234567890123456789" },
  { line: "  - 'uses': 'actions/checkout@v4'", reference: "actions/checkout@v4" },
  { line: "  - uses: docker://example/action@sha256:abcdef", reference: "docker://example/action@sha256:abcdef" }
];
for (const fixture of usesFixtures) {
  assert.equal(parseUsesLine(fixture.line), fixture.reference,
    "Quoted or unquoted GitHub Actions uses-key parsing fixture failed.");
}

let externalActionCount = 0;
const violations = [];

for (const file of workflowFiles) {
  const path = join(workflowRoot, file);
  const lines = readFileSync(path, "utf8").split("\n");

  for (let index = 0; index < lines.length; index++) {
    const line = lines[index];
    const match = line.match(/^\s*-?\s*uses:\s*([^\s#]+)(?:\s+#.*)?$/);
    if (!match) continue;

    const reference = match[1];
    const location = path + ":" + (index + 1);

    if (approvedLocalActionPattern.test(reference)) continue;
    if (immutableActionReferencePattern.test(reference)) {
      externalActionCount++;
      continue;
    }
    if (immutableDockerReferencePattern.test(reference)) {
      externalActionCount++;
      continue;
    }

    violations.push(location + " uses a mutable or unsupported action reference: " + reference);
  }
}

assert.ok(workflowFiles.length > 0, "No GitHub Actions workflow files were found.");
assert.deepEqual(violations, [],
  "Every external GitHub Action must be pinned to a full 40-character commit SHA.\n" +
  violations.join("\n"));
assert.ok(externalActionCount > 0,
  "Expected to find external actions so the pinning audit cannot silently pass an empty workflow set.");

console.log("GitHub Actions immutable-reference audit passed (" +
  workflowFiles.length + " workflows; " + externalActionCount + " externally referenced actions).");
