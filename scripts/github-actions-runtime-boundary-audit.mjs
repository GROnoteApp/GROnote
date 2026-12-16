import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

function auditJobTimeouts(workflows) {
  const issues = [];
  for (const [file, source] of Object.entries(workflows)) {
    const lines = source.split("\n");
    const jobsIndices = lines.flatMap((line, index) =>
      /^(?:jobs|"jobs"|'jobs'):\s*$/.test(line) ? [index] : []);
    if (jobsIndices.length !== 1) {
      issues.push(file + " must declare exactly one top-level jobs mapping.");
      continue;
    }
    const jobsIndex = jobsIndices[0];
    let inJob = false;
    let jobName = "";
    let timeout = null;
    let timeoutCount = 0;
    const finishJob = () => {
      if (!inJob) return;
      if (timeoutCount !== 1 || !Number.isInteger(timeout) || timeout < 1 || timeout > 30) {
        issues.push(file + ":" + jobName + " must declare exactly one timeout-minutes value between 1 and 30.");
      }
    };
    for (let index = jobsIndex + 1; index < lines.length; index++) {
      const line = lines[index];
      if (/^[^\s#][^:]*:/.test(line)) break;
      const job = line.match(/^  (?:"([A-Za-z0-9_-]+)"|'([A-Za-z0-9_-]+)'|([A-Za-z0-9_-]+)):\s*$/);
      if (job) {
        finishJob();
        inJob = true;
        jobName = job[1] ?? job[2] ?? job[3];
        timeout = null;
        timeoutCount = 0;
        continue;
      }
      if (!inJob) continue;
      const value = line.match(/^    (?:"timeout-minutes"|'timeout-minutes'|timeout-minutes):\s*(\d+)\s*(?:#.*)?$/);
      if (value) {
        timeoutCount++;
        timeout = Number(value[1]);
      }
    }
    finishJob();
  }
  return issues;
}
function auditDiagnosticGating(source) {
  const marker = "- name: Diagnose upstream SDK CDN responses";
  const start = source.indexOf(marker);
  if (start < 0) return ["The upstream SDK diagnostic step is missing."];
  const nextStep = source.indexOf("\n      - name:", start + marker.length);
  const block = source.slice(start, nextStep < 0 ? undefined : nextStep);
  const issues = [];
  if (!/^\s+if:\s*failure\(\)\s*$/m.test(block)) {
    issues.push("Upstream CDN diagnostics must run only when the production SDK check fails.");
  }
  if (!block.includes("AbortSignal.timeout(10_000)")) {
    issues.push("Diagnostic network requests must have a 10-second timeout.");
  }
  if (!block.includes("maxDiagnosticBytes") || !block.includes("1024 * 1024")) {
    issues.push("Diagnostic responses must retain the 1 MiB response-size bound.");
  }
  if (!block.includes("redirect: 'error'")) {
    issues.push("Diagnostic requests must reject redirects.");
  }
  return issues;
}

const workflowRoot = ".github/workflows";
const files = readdirSync(workflowRoot).filter(name => /\.ya?ml$/i.test(name)).sort();
assert.ok(files.length > 0, "No workflow files were found.");
const workflows = Object.fromEntries(files.map(file => [
  join(workflowRoot, file),
  readFileSync(join(workflowRoot, file), "utf8")
]));

const timeoutFixtures = [
  { "workflow.yml": "jobs:\n  build:\n    timeout-minutes: 10", valid: true },
  { "workflow.yml": "'jobs':\n  'build':\n    'timeout-minutes': 10", valid: true },
  { "workflow.yml": "jobs:\n  build:\n    steps: []", valid: false },
  { "workflow.yml": "jobs:\n  build:\n    timeout-minutes: 45", valid: false },
  { "workflow.yml": "jobs:\n  build:\n    timeout-minutes: 10\n    'timeout-minutes': 10", valid: false },
  { "workflow.yml": "jobs:\n  build:\n    steps:\n      - name: misleading nested timeout\n        timeout-minutes: 10", valid: false },
  { "workflow.yml": "jobs:\n  build:\n    timeout-minutes: 10\njobs:\n  deploy:\n    timeout-minutes: 10", valid: false }
];
for (const fixture of timeoutFixtures) {
  const { valid, ...input } = fixture;
  assert.equal(auditJobTimeouts(input).length === 0, valid, "Workflow timeout self-test failed.");
}

const diagnosticFixtures = [
  { source: " - name: Diagnose upstream SDK CDN responses\n        if: failure()\n        run: AbortSignal.timeout(10_000); const maxDiagnosticBytes = 1024 * 1024; redirect: 'error'", valid: true },
  { source: " - name: Diagnose upstream SDK CDN responses\n        if: always()\n        run: AbortSignal.timeout(10_000); const maxDiagnosticBytes = 1024 * 1024; redirect: 'error'", valid: false }
];
for (const fixture of diagnosticFixtures) {
  assert.equal(auditDiagnosticGating(fixture.source).length === 0, fixture.valid,
    "Diagnostic gating self-test failed.");
}

const timeoutIssues = auditJobTimeouts(workflows);
assert.deepEqual(timeoutIssues, [], "Unbounded GitHub Actions jobs found.\n" + timeoutIssues.join("\n"));
const smokeWorkflow = workflows[join(workflowRoot, "live-sdk-smoke.yml")];
assert.ok(smokeWorkflow, "Live SDK smoke-test workflow is missing.");
const diagnosticIssues = auditDiagnosticGating(smokeWorkflow);
assert.deepEqual(diagnosticIssues, [], "Live SDK diagnostic boundary violations found.\n" + diagnosticIssues.join("\n"));

const tailwindConfig = readFileSync("tailwind.config.js", "utf8");
for (const excluded of ["!./node_modules/**", "!./dist/**", "!./.git/**"]) {
  assert.ok(tailwindConfig.includes(excluded),
    "Tailwind content scanning must exclude " + excluded + ".");
}

console.log("GitHub Actions runtime boundary audit passed (" + files.length +
  " workflows have bounded job timeouts; CDN diagnostics are failure-gated and bounded; Tailwind excludes generated/dependency trees).");
