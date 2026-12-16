import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

function unquote(value) {
  const trimmed = value.trim();
  if ((trimmed.startsWith('"') && trimmed.endsWith('"')) ||
      (trimmed.startsWith("'") && trimmed.endsWith("'"))) {
    return trimmed.slice(1, -1);
  }
  return trimmed;
}

function parseNeedsValue(value, lines, startIndex, jobIndent) {
  const inline = value.trim();
  if (inline.startsWith("[") && inline.endsWith("]")) {
    const body = inline.slice(1, -1).trim();
    return body ? body.split(",").map(unquote).filter(Boolean) : [];
  }
  if (inline) return [unquote(inline)];

  const dependencies = [];
  for (let index = startIndex + 1; index < lines.length; index++) {
    const line = lines[index];
    if (!line.trim() || /^\s*#/.test(line)) continue;
    const indent = line.match(/^ */)[0].length;
    if (indent <= jobIndent) break;
    if (indent !== jobIndent + 2) break;
    const item = line.match(/^\s*-\s*(?:"([^"]+)"|'([^']+)'|([A-Za-z0-9_-]+))\s*(?:#.*)?$/);
    if (!item) break;
    dependencies.push(item[1] ?? item[2] ?? item[3]);
  }
  return dependencies;
}

function inspectJobGraph(source) {
  const lines = source.split("\n");
  const jobsIndices = lines.flatMap((line, index) =>
    /^(?:jobs|"jobs"|'jobs'):\s*$/.test(line) ? [index] : []);
  if (jobsIndices.length !== 1) return ["must declare exactly one top-level jobs mapping."];

  const jobsIndex = jobsIndices[0];
  const starts = [];
  for (let index = jobsIndex + 1; index < lines.length; index++) {
    const match = lines[index].match(/^  (?:"([A-Za-z0-9_-]+)"|'([A-Za-z0-9_-]+)'|([A-Za-z0-9_-]+)):\s*$/);
    if (match) starts.push({ index, id: match[1] ?? match[2] ?? match[3] });
  }
  if (!starts.length) return ["must declare at least one job under jobs:."];

  const violations = [];
  const graph = new Map();
  if (new Set(starts.map(job => job.id)).size !== starts.length) {
    violations.push("declares duplicate job identifiers.");
  }

  for (let jobIndex = 0; jobIndex < starts.length; jobIndex++) {
    const current = starts[jobIndex];
    const end = starts[jobIndex + 1]?.index ?? lines.length;
    const block = lines.slice(current.index + 1, end);
    const needsLines = block.flatMap((line, index) => {
      const match = line.match(/^    (?:needs|"needs"|'needs'):\s*(.*?)\s*$/);
      return match ? [{ index, value: match[1] }] : [];
    });
    if (needsLines.length > 1) {
      violations.push("job " + current.id + " declares duplicate needs keys.");
      continue;
    }
    const dependencies = needsLines.length
      ? parseNeedsValue(needsLines[0].value, block, needsLines[0].index, 4)
      : [];
    if (new Set(dependencies).size !== dependencies.length) {
      violations.push("job " + current.id + " declares duplicate dependencies.");
    }
    for (const dependency of dependencies) {
      if (dependency === current.id) {
        violations.push("job " + current.id + " depends on itself.");
      } else if (!starts.some(job => job.id === dependency)) {
        violations.push("job " + current.id + " depends on unknown job " + dependency + ".");
      }
    }
    graph.set(current.id, dependencies);
  }

  const visiting = new Set();
  const visited = new Set();
  function visit(job) {
    if (visiting.has(job)) return true;
    if (visited.has(job)) return false;
    visiting.add(job);
    for (const dependency of graph.get(job) ?? []) {
      if (graph.has(dependency) && visit(dependency)) return true;
    }
    visiting.delete(job);
    visited.add(job);
    return false;
  }
  for (const job of graph.keys()) {
    if (visit(job)) {
      violations.push("contains a cyclic job dependency involving " + job + ".");
      break;
    }
  }
  return violations;
}

const fixtures = [
  { source: "jobs:\n  build:\n  test:\n    needs: build\n", valid: true },
  { source: "jobs:\n  build:\n  test:\n    needs: [build]\n", valid: true },
  { source: "jobs:\n  build:\n  test:\n    needs:\n      - build\n", valid: true },
  { source: "jobs:\n  build:\n    needs: build\n", valid: false },
  { source: "jobs:\n  build:\n  test:\n    needs: missing\n", valid: false },
  { source: "jobs:\n  build:\n    needs: test\n  test:\n    needs: build\n", valid: false },
  { source: "jobs:\n  build:\n  test:\n    needs: [build, build]\n", valid: false },
  { source: "jobs:\n  build:\n    needs: build\n  build:\n", valid: false },
  { source: "jobs:\n  build:\n", valid: true },
  { source: "name: missing jobs\n", valid: false }
];
for (const fixture of fixtures) {
  assert.equal(inspectJobGraph(fixture.source).length === 0, fixture.valid,
    "GitHub Actions job dependency graph self-test failed.");
}

const workflowRoot = ".github/workflows";
const workflowFiles = readdirSync(workflowRoot)
  .filter(name => /\.ya?ml$/i.test(name))
  .sort();
assert.ok(workflowFiles.length > 0, "No GitHub Actions workflow files were found.");

const violations = [];
let jobCount = 0;
let dependencyCount = 0;
for (const file of workflowFiles) {
  const source = readFileSync(join(workflowRoot, file), "utf8");
  const issues = inspectJobGraph(source);
  for (const issue of issues) violations.push(".github/workflows/" + file + " " + issue);
  const jobsIndex = source.split("\n").findIndex(line => /^(?:jobs|"jobs"|'jobs'):\s*$/.test(line));
  if (jobsIndex < 0) continue;
  const lines = source.split("\n");
  const starts = lines.flatMap((line, index) =>
    /^  [A-Za-z0-9_-]+:\s*$/.test(line) ? [index] : []);
  jobCount += starts.length;
  for (const start of starts) {
    let end = start + 1;
    while (end < lines.length && !/^  [A-Za-z0-9_-]+:\s*$/.test(lines[end])) end++;
    if (lines.slice(start + 1, end).some(line => /^    needs:\s*/.test(line))) dependencyCount++;
  }
}
assert.deepEqual(violations, [],
  "GitHub Actions job dependency graph violations were found.\n" + violations.join("\n"));
assert.ok(jobCount > 0, "No workflow jobs were found; audit cannot silently pass an empty workflow set.");

console.log("GitHub Actions job dependency graph audit passed (" +
  workflowFiles.length + " workflows; " + jobCount + " jobs; " +
  dependencyCount + " jobs with explicit dependencies).");
