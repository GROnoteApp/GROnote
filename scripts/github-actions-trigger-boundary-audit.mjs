import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const workflowRoot = ".github/workflows";
const allowedEvents = new Set(["push", "pull_request", "schedule", "workflow_dispatch"]);

function eventName(line) {
  const match = line.match(/^  (?:"([^"]+)"|'([^']+)'|([A-Za-z0-9_-]+)):\s*(.*?)\s*$/);
  if (!match) return null;
  return { name: match[1] ?? match[2] ?? match[3], value: match[4] };
}

function inspectWorkflow(source, file) {
  const lines = source.split("\n");
  const jobsHeaders = lines.filter(line => /^(?:jobs|"jobs"|'jobs'):\s*$/.test(line));
  if (jobsHeaders.length !== 1) {
    return [file + " must declare exactly one top-level jobs mapping."];
  }
  const onHeaders = lines.flatMap((line, index) =>
    /^(?:on|"on"|'on'):\s*$/.test(line) ? [index] : []);
  if (onHeaders.length !== 1) {
    return [file + " must declare exactly one top-level on trigger mapping."];
  }

  const start = onHeaders[0];
  let end = lines.length;
  for (let index = start + 1; index < lines.length; index++) {
    if (/^[^\s#][^:]*:/.test(lines[index])) {
      end = index;
      break;
    }
  }

  const events = [];
  for (let index = start + 1; index < end; index++) {
    const line = lines[index];
    if (!line.trim() || /^\s*#/.test(line)) continue;
    const indent = line.match(/^ */)[0].length;
    if (indent < 2) continue;
    if (indent === 2) {
      const event = eventName(line);
      if (!event) return [file + " contains an unsupported or malformed event declaration: " + line.trim()];
      events.push(event);
    }
  }

  const issues = [];
  if (events.length === 0) issues.push(file + " must declare at least one explicit workflow event.");
  const names = events.map(event => event.name);
  if (new Set(names).size !== names.length) {
    issues.push(file + " must not declare duplicate workflow event keys.");
  }
  for (const event of events) {
    if (!allowedEvents.has(event.name)) {
      issues.push(file + " uses unreviewed workflow event '" + event.name +
        "'; only push, pull_request, schedule and workflow_dispatch are permitted.");
    }
    if (event.value && !event.value.startsWith("#")) {
      issues.push(file + " event '" + event.name + "' must use a nested mapping rather than an inline event value.");
    }
  }
  return issues;
}

const fixtures = [
  { source: "name: test\non:\n  push:\n    branches: [main]\njobs:\n", valid: true },
  { source: "on:\n  pull_request:\n    branches: [main]\n  workflow_dispatch:\njobs:\n", valid: true },
  { source: "on:\n  schedule:\n    - cron: '0 4 * * 1'\njobs:\n", valid: true },
  { source: "on:\n  pull_request_target:\n    types: [opened]\njobs:\n", valid: false },
  { source: "on:\n  workflow_run:\n    workflows: [CI]\njobs:\n", valid: false },
  { source: "on:\n  issue_comment:\n    types: [created]\njobs:\n", valid: false },
  { source: "on:\n  repository_dispatch:\njobs:\n", valid: false },
  { source: "on:\n  push:\n  push:\njobs:\n", valid: false },
  { source: "on:\n  push: [main]\njobs:\n", valid: false },
  { source: "on:\n  push:\n", valid: false },
  { source: "name: missing\njobs:\n", valid: false }
];
for (const fixture of fixtures) {
  assert.equal(inspectWorkflow(fixture.source, "fixture.yml").length === 0,
    fixture.valid, "GitHub Actions workflow trigger boundary self-test failed.");
}

const files = readdirSync(workflowRoot).filter(name => /\.ya?ml$/i.test(name)).sort();
assert.ok(files.length > 0, "No GitHub Actions workflow files were found.");
const violations = [];
let eventCount = 0;
for (const file of files) {
  const source = readFileSync(join(workflowRoot, file), "utf8");
  const issues = inspectWorkflow(source, file);
  violations.push(...issues);
  const start = source.split("\n").findIndex(line => /^(?:on|"on"|'on'):\s*$/.test(line));
  if (start >= 0) {
    for (const line of source.split("\n").slice(start + 1)) {
      if (/^[^\\s#][^:]*:/.test(line)) break;
      if (eventName(line)) eventCount++;
    }
  }
}
assert.ok(eventCount > 0, "No workflow events were inspected; audit cannot silently pass an empty set.");
assert.deepEqual(violations, [], "GitHub Actions workflow trigger violations found:\n" + violations.join("\n"));
console.log("GitHub Actions workflow trigger boundary audit passed (" + files.length +
  " workflows; " + eventCount + " explicitly allowlisted trigger declarations).");
