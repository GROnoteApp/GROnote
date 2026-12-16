import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

function parseKey(line) {
  const match = line.match(/^(\s*)(?:"([^"]+)"|'([^']+)'|([A-Za-z0-9_-]+)):\s*(.*?)\s*$/);
  return match ? { indent: match[1].length, key: match[2] ?? match[3] ?? match[4], value: match[5] } : null;
}

function hasWorkflowDispatch(source) {
  const lines = source.split("\n");
  const triggers = lines.flatMap((line, index) => {
    const entry = parseKey(line);
    return entry?.indent === 0 && entry.key === "on" ? [index] : [];
  });
  if (triggers.length !== 1) return false;
  for (let index = triggers[0] + 1; index < lines.length; index++) {
    const line = lines[index];
    if (!line.trim() || /^\s*#/.test(line)) continue;
    if (/^[^\s#][^:]*:/.test(line)) break;
    const entry = parseKey(line);
    if (entry?.indent === 2 && entry.key === "workflow_dispatch") return true;
  }
  return false;
}

function inspectDispatchJobs(source) {
  if (!hasWorkflowDispatch(source)) return [];
  const lines = source.split("\n");
  const jobsMappings = lines.flatMap((line, index) => {
    const entry = parseKey(line);
    return entry?.indent === 0 && entry.key === "jobs" && entry.value.trim() === "" ? [index] : [];
  });
  if (jobsMappings.length !== 1) return ["workflow_dispatch workflow must declare exactly one top-level jobs mapping."];
  const jobs = [];
  for (let index = jobsMappings[0] + 1; index < lines.length; index++) {
    if (/^[^\s#][^:]*:/.test(lines[index])) break;
    const entry = parseKey(lines[index]);
    if (entry?.indent === 2 && entry.value.trim() === "") jobs.push({ name: entry.key, start: index });
  }
  if (jobs.length === 0) return ["workflow_dispatch workflow must declare at least one job."];
  const issues = [];
  for (let jobIndex = 0; jobIndex < jobs.length; jobIndex++) {
    const job = jobs[jobIndex];
    const end = jobIndex + 1 < jobs.length ? jobs[jobIndex + 1].start : lines.length;
    const block = lines.slice(job.start, end);
    const permissionMappings = block.flatMap((line, index) => {
      const entry = parseKey(line);
      return entry?.indent === 4 && entry.key === "permissions" ? [index] : [];
    });
    if (permissionMappings.length > 1) {
      issues.push("job " + job.name + " must not duplicate its permissions mapping.");
    }
    if (permissionMappings.length === 0) continue;
    const permissionIndex = permissionMappings[0];
    const permissionEntry = parseKey(block[permissionIndex]);
    const permissionLines = block.slice(permissionIndex + 1).map(parseKey)
      .filter(entry => entry?.indent === 6);
    const grantsWrite = permissionEntry.value.trim() === "write-all" ||
      permissionLines.some(entry => entry.value.trim() === "write");
    if (!grantsWrite) continue;
    const guards = block.map(parseKey).filter(entry => entry?.indent === 4 && entry.key === "if");
    const condition = guards.length === 1 ? guards[0].value.trim() : "";
    const guarded = condition === "github.ref == 'refs/heads/main'" ||
      condition === "github.event_name != 'workflow_dispatch' || github.ref == 'refs/heads/main'";
    if (!guarded) {
      issues.push("job " + job.name + " grants write permissions to manually dispatched refs without a main-branch guard.");
    }
  }
  return issues;
}
const fixtures = [
  { source: "on:\n  workflow_dispatch:\njobs:\n  deploy:\n    if: github.ref == 'refs/heads/main'\n    permissions:\n      contents: write\n", valid: true },
  { source: "on:\n  push:\n  workflow_dispatch:\njobs:\n  analyze:\n    if: github.event_name != 'workflow_dispatch' || github.ref == 'refs/heads/main'\n    permissions:\n      security-events: write\n", valid: true },
  { source: "on:\n  workflow_dispatch:\njobs:\n  deploy:\n    permissions:\n      contents: write\n", valid: false },
  { source: "on:\n  workflow_dispatch:\njobs:\n  inspect:\n    permissions:\n      contents: read\n", valid: true },
  { source: "on:\n  push:\njobs:\n  deploy:\n    permissions:\n      contents: write\n", valid: true },
  { source: "on:\n  workflow_dispatch:\njobs:\n  deploy:\n    if: always()\n    permissions:\n      contents: write\n", valid: false },
  { source: "'on':\n  'workflow_dispatch':\n'jobs':\n  'deploy':\n    'if': github.ref == 'refs/heads/main'\n    'permissions':\n      'contents': write\n", valid: true },
  { source: "'on':\n  'workflow_dispatch':\n'jobs':\n  'deploy':\n    'permissions':\n      'contents': write\n", valid: false },
  { source: "on:\n  workflow_dispatch:\njobs:\n  deploy:\n    permissions:\n      contents: read\n    'permissions':\n      contents: write\n", valid: false },
  { source: "on:\n  workflow_dispatch:\njobs:\n  deploy:\n    'if': always()\n    'permissions':\n      'contents': write\n", valid: false }
];
for (const fixture of fixtures) {
  assert.equal(inspectDispatchJobs(fixture.source).length === 0, fixture.valid,
    "Manual-dispatch privilege boundary fixture failed.");
}

const root = ".github/workflows";
const files = readdirSync(root).filter(name => /\.ya?ml$/i.test(name)).sort();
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
assert.deepEqual(issues, [], "Privileged manual-dispatch workflow boundaries failed:\n" + issues.join("\n"));
console.log("GitHub Actions manual-dispatch privilege boundary audit passed (" + dispatchWorkflows +
  " manually dispatched workflows; every write-capable job is restricted to main).");
