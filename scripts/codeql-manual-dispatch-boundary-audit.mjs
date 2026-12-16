import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

function auditManualDispatchBoundary(source) {
  const jobs = source.match(/^jobs:\s*\n([\s\S]*)$/m)?.[1] || "";
  const analyze = jobs.match(/^  analyze:\s*\n([\s\S]*?)(?=^  [A-Za-z0-9_-]+:\s*$|\s*$)/m)?.[1] || "";
  const issues = [];
  if (!analyze) issues.push("CodeQL analyze job must exist.");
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
  { source: "jobs:\n  analyze:\n    if: github.event_name != 'workflow_dispatch' || github.ref == 'refs/heads/main'\n    permissions:\n      security-events: write\n      upload: github.event.pull_request.head.repo.full_name == github.repository", valid: true },
  { source: "jobs:\n  analyze:\n    permissions:\n      security-events: write\n      upload: github.event.pull_request.head.repo.full_name == github.repository", valid: false },
  { source: "jobs:\n  analyze:\n    if: github.ref == 'refs/heads/main'\n    permissions:\n      security-events: write\n      upload: github.event.pull_request.head.repo.full_name == github.repository", valid: false },
  { source: "jobs:\n  analyze:\n    if: github.event_name != 'workflow_dispatch' || github.ref == 'refs/heads/main'\n    permissions:\n      contents: write\n      upload: github.event.pull_request.head.repo.full_name == github.repository", valid: false }
];
for (const fixture of fixtures) {
  assert.equal(auditManualDispatchBoundary(fixture.source).length === 0, fixture.valid,
    "CodeQL manual-dispatch boundary self-test failed.");
}

const source = readFileSync(".github/workflows/codeql.yml", "utf8");
const violations = auditManualDispatchBoundary(source);
assert.deepEqual(violations, [], "CodeQL manual-dispatch boundary violations found:\n" + violations.join("\n"));
console.log("CodeQL manual-dispatch boundary audit passed (write-capable analysis is restricted to manual runs on main; fork SARIF upload remains disabled).");
