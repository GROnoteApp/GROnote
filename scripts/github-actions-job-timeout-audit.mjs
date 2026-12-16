import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const workflowRoot = ".github/workflows";

function inspectJobTimeouts(source, file) {
  const lines = source.split("\n");
  const jobsHeaders = lines.flatMap((line, index) =>
    /^(?:jobs|"jobs"|'jobs'):\s*$/.test(line) ? [index] : []);
  if (jobsHeaders.length !== 1) {
    return ["must declare exactly one top-level jobs mapping."];
  }

  const jobsIndex = jobsHeaders[0];
  const jobStarts = [];
  for (let index = jobsIndex + 1; index < lines.length; index++) {
    if (/^[^\s#][^:]*:/.test(lines[index])) break;
    const match = lines[index].match(/^  (?:"([A-Za-z0-9_-]+)"|'([A-Za-z0-9_-]+)'|([A-Za-z0-9_-]+)):\s*$/);
    if (match) jobStarts.push({ index, name: match[1] ?? match[2] ?? match[3] });
  }
  if (!jobStarts.length) return ["must define at least one job."];

  const issues = [];
  for (let position = 0; position < jobStarts.length; position++) {
    const start = jobStarts[position];
    const end = jobStarts[position + 1]?.index ?? lines.length;
    const block = lines.slice(start.index + 1, end);
    const matches = block.flatMap((line, offset) => {
      const match = line.match(/^    (?:timeout-minutes|"timeout-minutes"|'timeout-minutes'):\s*(.*?)\s*$/);
      return match ? [{ value: match[1], line: start.index + 2 + offset }] : [];
    });
    if (matches.length !== 1) {
      issues.push(start.name + " must declare exactly one job-level timeout-minutes value.");
      continue;
    }
    if (!/^(?:[1-9]|[1-5][0-9]|60)$/.test(matches[0].value)) {
      issues.push(start.name + " timeout-minutes must be an unquoted integer from 1 to 60.");
    }
  }
  return issues;
}

const fixtures = [
  { source: "jobs:\n  build:\n    runs-on: ubuntu-latest\n    timeout-minutes: 10\n", valid: true },
  { source: "jobs:\n  build:\n    timeout-minutes: 60\n  test:\n    timeout-minutes: 5\n", valid: true },
  { source: "jobs:\n  build:\n    runs-on: ubuntu-latest\n", valid: false },
  { source: "jobs:\n  build:\n    timeout-minutes: 0\n", valid: false },
  { source: "jobs:\n  build:\n    timeout-minutes: 61\n", valid: false },
  { source: "jobs:\n  build:\n    timeout-minutes: \"10\"\n", valid: false },
  { source: "jobs:\n  build:\n    timeout-minutes: 10\n    'timeout-minutes': 12\n", valid: false },
  { source: "jobs:\n", valid: false }
];
for (const fixture of fixtures) {
  assert.equal(inspectJobTimeouts(fixture.source, "fixture.yml").length === 0,
    fixture.valid, "GitHub Actions job timeout policy self-test failed.");
}

const files = readdirSync(workflowRoot).filter(name => /\.ya?ml$/i.test(name)).sort();
assert.ok(files.length > 0, "No GitHub Actions workflow files were found.");
const violations = [];
let jobCount = 0;
for (const file of files) {
  const source = readFileSync(join(workflowRoot, file), "utf8");
  const issues = inspectJobTimeouts(source, file);
  for (const issue of issues) violations.push(file + " " + issue);
  jobCount += (source.match(/^  [A-Za-z0-9_-]+:\s*$/gm) ?? []).length;
}
assert.deepEqual(violations, [],
  "GitHub Actions job timeout policy violations were found.\n" + violations.join("\n"));
console.log("GitHub Actions job timeout audit passed (" + files.length +
  " workflows; " + jobCount + " jobs; each job has a bounded 1–60 minute timeout).");
