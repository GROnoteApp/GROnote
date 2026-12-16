import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

function hasWorkflowDispatch(source) {
  const lines = source.split("\n");
  const triggerIndex = lines.findIndex(line => /^(?:on|"on"|'on'):\\s*(?:#.*)?$/.test(line));
  if (triggerIndex < 0) return false;
  for (let index = triggerIndex + 1; index < lines.length; index++) {
    const line = lines[index];
    if (!line.trim() || /^\\s*#/.test(line)) continue;
    if (/^[^\\s#][^:]*:/.test(line)) break;
    if (/^  workflow_dispatch:\\s*(?:#.*)?$/.test(line)) return true;
  }
  return false;
}

function inspectDispatchJobs(source) {
  if (!hasWorkflowDispatch(source)) return [];
  const lines = source.split("\n");
  const jobsIndex = lines.findIndex(line => /^jobs:\\s*$/.test(line));
  if (jobsIndex < 0) return ["workflow_dispatch workflow must declare jobs."];
  const jobs = [];
  for (let index = jobsIndex + 1; index < lines.length; index++) {
    const match = lines[index].match(/^  ([A-Za-z0-9_-]+):\\s*$/);
    if (match) jobs.push({ name: match[1], start: index });
  }
  const issues = [];
  for (let jobIndex = 0; jobIndex < jobs.length; jobIndex++) {
    const job = jobs[jobIndex];
    const end = jobIndex + 1 < jobs.length ? jobs[jobIndex + 1].start : lines.length;
    const block = lines.slice(job.start, end);
    const permissionIndex = block.findIndex(line => /^    permissions:\\s*/.test(line));
    if (permissionIndex < 0) continue;
    const permissionLines = [block[permissionIndex], ...block.slice(permissionIndex + 1).filter(line => {
      if (!line.trim()) return false;
      return /^      [a-z][a-z-]*:\\s*(?:read|write|none)\\s*$/.test(line);
    })];
    const grantsWrite = permissionLines.some(line => /:\\s*write\\s*$/.test(line) || /permissions:\\s*write-all/.test(line));
    if (!grantsWrite) continue;
    const guard = block.find(line => /^    if:\\s*/.test(line)) || "";
    const condition = guard.replace(/^    if:\\s*/, "").trim();
    const guarded = condition === "github.ref == 'refs/heads/main'" ||
      condition === "github.event_name != 'workflow_dispatch' || github.ref == 'refs/heads/main'";
    if (!guarded) {
      issues.push("job " + job.name + " grants write permissions to manually dispatched refs without a main-branch guard.");
    }
  }
  return issues;
}

const fixtures = [
  { source: "on:\\n  workflow_dispatch:\\njobs:\\n  deploy:\\n    if: github.ref == 'refs/heads/main'\\n    permissions:\\n      contents: write\\n", valid: true },
  { source: "on:\\n  push:\\n  workflow_dispatch:\\njobs:\\n  analyze:\\n    if: github.event_name != 'workflow_dispatch' || github.ref == 'refs/heads/main'\\n    permissions:\\n      security-events: write\\n", valid: true },
  { source: "on:\\n  workflow_dispatch:\\njobs:\\n  deploy:\\n    permissions:\\n      contents: write\\n", valid: false },
  { source: "on:\\n  workflow_dispatch:\\njobs:\\n  inspect:\\n    permissions:\\n      contents: read\\n", valid: true },
  { source: "on:\\n  push:\\njobs:\\n  deploy:\\n    permissions:\\n      contents: write\\n", valid: true },
  { source: "on:\\n  workflow_dispatch:\\njobs:\\n  deploy:\\n    if: always()\\n    permissions:\\n      contents: write\\n", valid: false }
];
for (const fixture of fixtures) {
  assert.equal(inspectDispatchJobs(fixture.source).length === 0, fixture.valid,
    "Manual-dispatch privilege boundary fixture failed.");
}

const root = ".github/workflows";
const files = readdirSync(root).filter(name => /\\.ya?ml$/i.test(name)).sort();
assert.ok(files.length > 0, "No GitHub Actions workflows found.");
const issues = [];
let dispatchWorkflows = 0;
for (const file of files) {
  const path = join(root, file);
  const source = readFileSync(path, "utf8");
  if (hasWorkflowDispatch(source)) dispatchWorkflows++;
  for (const issue of inspectDispatchJobs(source)) issues.push(path + ": " + issue);
}
assert.ok(dispatchWorkflows > 0, "No manually dispatched workflows found; audit cannot silently pass.");
assert.deepEqual(issues, [], "Privileged manual-dispatch workflow boundaries failed:\\n" + issues.join("\\n"));
console.log("GitHub Actions manual-dispatch privilege boundary audit passed (" + dispatchWorkflows +
  " manually dispatched workflows; every write-capable job is restricted to main).");
