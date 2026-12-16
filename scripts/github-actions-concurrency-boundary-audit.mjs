import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const workflowRoot = ".github/workflows";
const nonCancellableWorkflows = new Set(["generate-pwa-icon.yml"]);

function inspectConcurrency(source, file) {
  const lines = source.split("\n");
  const index = lines.findIndex(line => /^concurrency:\s*$/.test(line));
  if (index < 0) return ["must declare workflow-level concurrency controls."];
  const block = [];
  for (let cursor = index + 1; cursor < lines.length; cursor++) {
    const line = lines[cursor];
    if (line.trim() && !/^\s/.test(line)) break;
    block.push(line);
  }
  const value = key => {
    const match = block.join("\n").match(new RegExp("^  " + key + ":\\s*(.*?)\\s*$", "m"));
    return match?.[1];
  };
  const group = value("group");
  const cancel = value("cancel-in-progress");
  const issues = [];
  if (!group || !/^[a-z0-9-]+-(?:\$\{\{ github\.workflow \}\}-)?\$\{\{ github\.ref \}\}$/.test(group)) {
    issues.push("must use a stable workflow-specific concurrency group ending in github.ref.");
  }
  if (cancel !== "true" && cancel !== "false") {
    issues.push("must set cancel-in-progress explicitly to true or false.");
  }
  const expectedCancel = nonCancellableWorkflows.has(file) ? "false" : "true";
  if (cancel && cancel !== expectedCancel) {
    issues.push("must set cancel-in-progress: " + expectedCancel +
      (expectedCancel === "false" ? " so an in-flight icon commit is not interrupted." :
        " so obsolete CI runs do not consume resources."));
  }
  return issues;
}

const fixtures = [
  { file: "security-audit.yml", source: "concurrency:\n  group: security-audit-\u0024{{ github.ref }}\n  cancel-in-progress: true\njobs:\n", valid: true },
  { file: "generate-pwa-icon.yml", source: "concurrency:\n  group: pwa-icon-\u0024{{ github.ref }}\n  cancel-in-progress: false\njobs:\n", valid: true },
  { file: "security-audit.yml", source: "jobs:\n", valid: false },
  { file: "security-audit.yml", source: "concurrency:\n  group: security-audit-static\n  cancel-in-progress: true\njobs:\n", valid: false },
  { file: "security-audit.yml", source: "concurrency:\n  group: security-audit-\u0024{{ github.ref }}\njobs:\n", valid: false },
  { file: "generate-pwa-icon.yml", source: "concurrency:\n  group: pwa-icon-\u0024{{ github.ref }}\n  cancel-in-progress: true\njobs:\n", valid: false }
];
for (const fixture of fixtures) {
  assert.equal(inspectConcurrency(fixture.source, fixture.file).length === 0,
    fixture.valid, "GitHub Actions concurrency policy self-test failed.");
}

const workflowFiles = readdirSync(workflowRoot).filter(name => /\.ya?ml$/i.test(name)).sort();
assert.ok(workflowFiles.length > 0, "No GitHub Actions workflow files were found.");
const groups = new Map();
const violations = [];
for (const file of workflowFiles) {
  const source = readFileSync(join(workflowRoot, file), "utf8");
  for (const issue of inspectConcurrency(source, file)) violations.push(file + " " + issue);
  const block = source.match(/^concurrency:\n([\s\S]*?)(?=^[^\s]|$)/m)?.[1] || "";
  const group = block.match(/^  group:\s*(.*?)\s*$/m)?.[1];
  if (group) {
    const previous = groups.get(group);
    if (previous) violations.push(file + " shares concurrency group with " + previous + ".");
    else groups.set(group, file);
  }
}
assert.deepEqual(violations, [],
  "GitHub Actions concurrency boundary violations were found.\n" + violations.join("\n"));
assert.equal(groups.size, workflowFiles.length,
  "Every workflow must have its own independent concurrency group.");
console.log("GitHub Actions concurrency boundary audit passed (" +
  workflowFiles.length + " workflows; unique ref-scoped groups; cancellation policy verified).");
