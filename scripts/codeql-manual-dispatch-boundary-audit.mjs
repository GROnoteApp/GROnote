import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

function auditManualDispatchBoundary(source) {
  const lines = source.split("\n");
  const start = lines.findIndex(line => /^  analyze:\s*$/.test(line));
  const issues = [];
  if (start < 0) return ["CodeQL analyze job must exist."];
  let end = lines.length;
  for (let index = start + 1; index < lines.length; index++) {
    if (/^  [A-Za-z0-9_-]+:\s*$/.test(lines[index])) {
      end = index;
      break;
    }
  }
  const analyze = lines.slice(start + 1, end).join("\n");
  if (!/^    if:\s*github\.event_name\s*!=\s*'workflow_dispatch'\s*\|\|\s*github\.ref\s*==\s*'refs\/heads\/main'\s*$/m.test(analyze)) {
    issues.push("The write-capable CodeQL job must restrict manual dispatches to refs/heads/main.");
  }
  if (!/^      security-events:\s*write\s*$/m.test(analyze)) {
    issues.push("The CodeQL job must retain its explicitly scoped security-events: write permission.");
  }
  if (!source.includes("github.event.pull_request.head.repo.full_name == github.repository")) {
    issues.push("Fork pull requests must remain excluded from privileged SARIF uploads.");
  }
  return issues;
}

const fixtures = [
  { source: "jobs:\n  analyze:\n    if: github.event_name != 'workflow_dispatch' || github.ref == 'refs/heads/main'\n    permissions:\n      security-events: write\n      upload: github.event.pull_request.head.repo.full_name == github.repository\n", valid: true },
  { source: "jobs:\n  analyze:\n    permissions:\n      security-events: write\n      upload: github.event.pull_request.head.repo.full_name == github.repository\n", valid: false },
  { source: "jobs:\n  analyze:\n    if: github.ref == 'refs/heads/main'\n    permissions:\n      security-events: write\n      upload: github.event.pull_request.head.repo.full_name == github.repository\n", valid: false },
  { source: "jobs:\n  analyze:\n    if: github.event_name != 'workflow_dispatch' || github.ref == 'refs/heads/main'\n    permissions:\n      contents: write\n      upload: github.event.pull_request.head.repo.full_name == github.repository\n", valid: false }
];
for (const fixture of fixtures) {
  assert.equal(auditManualDispatchBoundary(fixture.source).length === 0, fixture.valid,
    "CodeQL manual-dispatch boundary self-test failed.");
}

const source = readFileSync(".github/workflows/codeql.yml", "utf8");
const violations = auditManualDispatchBoundary(source);
assert.deepEqual(violations, [], "CodeQL manual-dispatch boundary violations found:\n" + violations.join("\n"));
console.log("CodeQL manual-dispatch boundary audit passed (write-capable analysis is restricted to manual runs on main; fork SARIF upload remains disabled).");
