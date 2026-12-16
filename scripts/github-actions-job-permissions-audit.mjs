import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const workflowRoot = ".github/workflows";
const workflowFiles = readdirSync(workflowRoot)
  .filter(name => /\.ya?ml$/i.test(name))
  .sort();

// These are the only reviewed job-level permission exceptions. Keep the
// workflow token empty by default and grant each job only its required scope.
const reviewedJobPermissions = new Map([
  [".github/workflows/codeql.yml:analyze", [
    ["actions", "read"],
    ["contents", "read"],
    ["security-events", "write"]
  ]],
  [".github/workflows/generate-pwa-icon.yml:render-icon", [
    ["contents", "read"]
  ]],
  [".github/workflows/generate-pwa-icon.yml:commit-icon", [
    ["contents", "write"]
  ]]
]);

function hasYamlKey(line, key, indent) {
  const rest = line.slice(indent);
  return line.length - rest.length === indent &&
    (rest.startsWith(key + ":") || rest.startsWith("'" + key + "':") || rest.startsWith("\"" + key + "\":"));
}

function yamlKeyValue(line, key, indent) {
  return line.slice(indent).replace(new RegExp("^(?:" + key + "|'" + key + "'|\\\"" + key + "\\\"):\\s*"), "");
}

function matchJobStart(line) {
  const match = line.match(/^  (?:(?:"|')?([A-Za-z0-9_-]+)(?:"|')?):\\s*$/);
  return match;
}

function parsePermissionBlock(block, inlineValue = "") {
  const inline = inlineValue.trim();
  if (inline === "{}") return [];
  assert.equal(inline, "", "Permission mappings must use an empty object or an indented mapping.");

  const entries = [];
  for (const line of block.split("\n")) {
    if (!line.trim()) continue;
    const match = line.match(/^      ([a-z][a-z-]*):\s*(read|write|none)\s*$/);
    assert.ok(match, "Malformed or unexpectedly nested job permission entry: " + line.trim());
    entries.push([match[1], match[2]]);
  }
  assert.equal(new Set(entries.map(([name]) => name)).size, entries.length,
    "Permission names must not be duplicated.");
  return entries.sort(([a], [b]) => a.localeCompare(b));
}

function extractPermissionBlock(lines, startIndex, indent) {
  const entries = [];
  for (let index = startIndex + 1; index < lines.length; index++) {
    const line = lines[index];
    if (!line.trim()) continue;
    const leading = line.match(/^ */)[0].length;
    if (leading < indent) break;
    entries.push(line);
  }
  return entries.join("\n");
}

function parseWorkflowPermissions(source, file) {
  const lines = source.split("\n");
  const workflowPermissionIndices = lines.flatMap((line, index) => hasYamlKey(line, "permissions", 0) ? [index] : []);
  assert.equal(workflowPermissionIndices.length, 1, file + " must declare exactly one top-level workflow permission block.");
  const workflowPermissionIndex = workflowPermissionIndices[0];
  const workflowInline = yamlKeyValue(lines[workflowPermissionIndex], "permissions", 0).trim();
  if (workflowInline === "{}") {
    // No token permissions are granted by default.
  } else {
    const block = extractPermissionBlock(lines, workflowPermissionIndex, 2);
    const workflowEntries = [];
    for (const line of block.split("\n")) {
      if (!line.trim()) continue;
      const match = line.match(/^  ([a-z][a-z-]*):\s*(read|write|none)\s*$/);
      assert.ok(match, file + " has a malformed workflow-level permission entry.");
      workflowEntries.push([match[1], match[2]]);
    }
    assert.deepEqual(workflowEntries, [["contents", "read"]],
      file + " may grant only workflow-level contents: read or an empty permission set.");
  }

  const jobsIndices = lines.flatMap((line, index) => hasYamlKey(line, "jobs", 0) ? [index] : []);
  assert.equal(jobsIndices.length, 1, file + " must declare exactly one top-level jobs block.");
  const jobsIndex = jobsIndices[0];
  const jobStarts = [];
  for (let index = jobsIndex + 1; index < lines.length; index++) {
    const match = matchJobStart(lines[index]);
    if (match) jobStarts.push({ index, name: match[1] });
  }
  assert.ok(jobStarts.length > 0, file + " must declare at least one job.");
  assert.equal(new Set(jobStarts.map(job => job.name)).size, jobStarts.length, file + " must not declare duplicate job identifiers.");

  for (let jobIndex = 0; jobIndex < jobStarts.length; jobIndex++) {
    const start = jobStarts[jobIndex].index;
    const end = jobIndex + 1 < jobStarts.length ? jobStarts[jobIndex + 1].index : lines.length;
    const jobLines = lines.slice(start, end);
    // Match every permissions form, including inline write-all or read-all,
    // so shorthand grants cannot bypass the reviewed exception list.
    const permissionLines = jobLines.flatMap((line, index) => hasYamlKey(line, "permissions", 4) ? [index] : []);
    assert.ok(permissionLines.length <= 1, file + ":" + jobStarts[jobIndex].name + " must not contain duplicate job-level permissions keys.");
    const permissionLine = permissionLines[0] ?? -1;
    const key = file + ":" + jobStarts[jobIndex].name;
    const expected = reviewedJobPermissions.get(key);

    if (permissionLine === -1) {
      assert.equal(expected, undefined,
        key + " is missing its explicitly reviewed job-level permission block.");
      continue;
    }

    const inline = yamlKeyValue(jobLines[permissionLine], "permissions", 4).trim();
    const block = extractPermissionBlock(jobLines, permissionLine, 6);
    const actual = parsePermissionBlock(block, inline);
    assert.ok(expected, key + " has an unreviewed job-level permission override.");
    assert.deepEqual(actual, expected,
      key + " must retain its exact least-privilege permission allowlist.");
  }
}

const duplicateKeyFixtures = [
  { source: "permissions: {}\njobs:\n  build:\n", valid: true },
  { source: "permissions: {}\npermissions: {}\njobs:\n  build:\n", valid: false },
  { source: "permissions: {}\n'permissions': {}\njobs:\n  build:\n", valid: false },
  { source: "permissions: {}\njobs:\n  build:\n  build:\n", valid: false },
  { source: "permissions: {}\njobs:\n  build:\n  'build':\n", valid: false },
  { source: "'permissions': {}\n'jobs':\n  'build':\n", valid: true }
];
for (const fixture of duplicateKeyFixtures) {
  const lines = fixture.source.split("\n");
  const permissionCount = lines.filter(line => hasYamlKey(line, "permissions", 0)).length;
  const jobsCount = lines.filter(line => hasYamlKey(line, "jobs", 0)).length;
  const jobNames = lines.flatMap(line => {
    const match = matchJobStart(line);
    return match ? [match[1]] : [];
  });
  const valid = permissionCount === 1 && jobsCount === 1 && new Set(jobNames).size === jobNames.length;
  assert.equal(valid, fixture.valid, "Duplicate workflow permission/job key fixture failed.");
}

assert.deepEqual([...reviewedJobPermissions.keys()].sort(), [
  ".github/workflows/codeql.yml:analyze",
  ".github/workflows/generate-pwa-icon.yml:commit-icon",
  ".github/workflows/generate-pwa-icon.yml:render-icon"
].sort(), "The reviewed job permission exception list must remain explicit.");

for (const file of workflowFiles) {
  const path = join(workflowRoot, file);
  parseWorkflowPermissions(readFileSync(path, "utf8"), ".github/workflows/" + file);
}

console.log("GitHub Actions workflow and job token permissions passed the exact least-privilege audit (" +
  workflowFiles.length + " workflows; " + reviewedJobPermissions.size + " reviewed job overrides).");
