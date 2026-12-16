import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

function keyAtIndent(line, key, indent) {
  const match = line.match(/^( *)(?:"([^"]+)"|'([^']+)'|([A-Za-z0-9_-]+)):\s*(.*?)\s*$/);
  if (!match || match[1].length !== indent) return null;
  const name = match[2] ?? match[3] ?? match[4];
  return name === key ? match[5] : null;
}

function inspectWorkflow(source, file) {
  const lines = source.split("\n");
  const jobsIndices = lines.flatMap((line, index) =>
    keyAtIndent(line, "jobs", 0) !== null ? [index] :
      (/^(?:jobs|"jobs"|'jobs'):\s*$/.test(line) ? [index] : []));
  if (jobsIndices.length !== 1) {
    return [file + " must declare exactly one top-level jobs mapping."];
  }

  const jobsIndex = jobsIndices[0];
  const starts = [];
  for (let index = jobsIndex + 1; index < lines.length; index++) {
    if (/^[^\s#][^:]*:/.test(lines[index])) break;
    const match = lines[index].match(/^  (?:"([A-Za-z0-9_-]+)"|'([A-Za-z0-9_-]+)'|([A-Za-z0-9_-]+)):\s*$/);
    if (match) starts.push({ index, name: match[1] ?? match[2] ?? match[3] });
  }
  const issues = [];
  if (starts.length === 0) return [file + " must declare at least one job."];

  for (let jobIndex = 0; jobIndex < starts.length; jobIndex++) {
    const start = starts[jobIndex].index;
    const end = jobIndex + 1 < starts.length ? starts[jobIndex + 1].index : lines.length;
    const block = lines.slice(start, end);
    const jobName = starts[jobIndex].name;
    const runnerLines = block.flatMap((line, index) =>
      /^(?:    runs-on|"    runs-on"|'    runs-on'):\s*/.test(line) ? [index] :
        (/^    (?:"runs-on"|'runs-on'|runs-on):/.test(line) ? [index] : []));
    if (runnerLines.length !== 1) {
      issues.push(file + ":" + jobName + " must declare exactly one direct runs-on value.");
    } else {
      const line = block[runnerLines[0]];
      const match = line.match(/^    (?:runs-on|"runs-on"|'runs-on'):\s*(.*?)\s*$/);
      if (!match || !/^(?:ubuntu-latest|"ubuntu-latest"|'ubuntu-latest')(?:\s+#.*)?$/.test(match[1])) {
        issues.push(file + ":" + jobName + " must run on the reviewed GitHub-hosted ubuntu-latest runner only.");
      }
    }

    for (const key of ["container", "services"]) {
      const keyPattern = new RegExp("^    (?:\"" + key + "\"|\x27" + key + "\x27|" + key + "):");
      const occurrences = block.filter(line => keyPattern.test(line));
      if (occurrences.length) {
        issues.push(file + ":" + jobName + " must not introduce job-level " + key +
          " execution environments without a separate isolation review.");
      }
    }
  }
  return issues;
}

const fixtures = [
  { source: "jobs:\n  build:\n    runs-on: ubuntu-latest\n", valid: true },
  { source: "jobs:\n  build:\n    'runs-on': 'ubuntu-latest'\n", valid: true },
  { source: "jobs:\n  build:\n    runs-on: self-hosted\n", valid: false },
  { source: "jobs:\n  build:\n    runs-on: [self-hosted, linux]\n", valid: false },
  { source: "jobs:\n  build:\n    runs-on:\n      group: production\n", valid: false },
  { source: "jobs:\n  build:\n    runs-on: ubuntu-latest\n    container: node:22\n", valid: false },
  { source: "jobs:\n  build:\n    runs-on: ubuntu-latest\n    services:\n      db:\n        image: postgres\n", valid: false },
  { source: "jobs:\n  build:\n    runs-on: ubuntu-latest\n    'runs-on': ubuntu-latest\n", valid: false },
  { source: "jobs:\n  build:\n    steps: []\n", valid: false },
  { source: "jobs:\n  build:\n    runs-on: ubuntu-latest\njobs:\n  deploy:\n    runs-on: ubuntu-latest\n", valid: false }
];
for (const fixture of fixtures) {
  assert.equal(inspectWorkflow(fixture.source, "fixture.yml").length === 0,
    fixture.valid, "GitHub Actions runner isolation self-test failed.");
}

const root = ".github/workflows";
const files = readdirSync(root).filter(name => /\.ya?ml$/i.test(name)).sort();
assert.ok(files.length > 0, "No GitHub Actions workflow files found.");
const violations = [];
let jobCount = 0;
for (const file of files) {
  const source = readFileSync(join(root, file), "utf8");
  for (const issue of inspectWorkflow(source, file)) violations.push(issue);
  const lines = source.split("\n");
  const jobsIndex = lines.findIndex(line => /^(?:jobs|"jobs"|'jobs'):\s*$/.test(line));
  if (jobsIndex >= 0) {
    for (let index = jobsIndex + 1; index < lines.length; index++) {
      if (/^[^\s#][^:]*:/.test(lines[index])) break;
      if (/^  (?:["']?[A-Za-z0-9_-]+["']?):\s*$/.test(lines[index])) jobCount++;
    }
  }
}
assert.ok(jobCount > 0, "No GitHub Actions jobs found; audit cannot silently pass an empty set.");
assert.deepEqual(violations, [], "GitHub Actions runner isolation violations found:\n" + violations.join("\n"));
console.log("GitHub Actions runner isolation audit passed (" + files.length +
  " workflows; " + jobCount + " jobs restricted to GitHub-hosted ubuntu-latest without job containers or services).");
