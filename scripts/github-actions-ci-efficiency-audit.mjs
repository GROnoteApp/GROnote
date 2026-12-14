import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const primary = readFileSync(".github/workflows/security-audit.yml", "utf8");
const syntax = readFileSync(".github/workflows/security-checks.yml", "utf8");

function countCommand(source, command) {
  return source.split("\n").filter(line => {
    const match = line.match(/^\s*run:\s*(.*?)\s*$/);
    return match && match[1] === command;
  }).length;
}

function auditWorkflowSeparation(primarySource, syntaxSource) {
  const issues = [];
  if (countCommand(primarySource, "npm ci --ignore-scripts --no-audit --no-fund") !== 1) {
    issues.push("The primary security workflow must install locked dependencies exactly once.");
  }
  if (countCommand(primarySource, "npm run build") !== 1) {
    issues.push("The primary security workflow must run the production build exactly once.");
  }
  if (countCommand(syntaxSource, "npm ci --ignore-scripts --no-audit --no-fund") !== 0) {
    issues.push("The syntax workflow must not repeat dependency installation.");
  }
  if (countCommand(syntaxSource, "npm run build") !== 0) {
    issues.push("The syntax workflow must not repeat the production build.");
  }
  return issues;
}

const fixtures = [
  {
    primary: "run: npm ci --ignore-scripts --no-audit --no-fund\nrun: npm run build",
    syntax: "run: node --check app.js",
    valid: true
  },
  {
    primary: "run: npm ci --ignore-scripts --no-audit --no-fund\nrun: npm run build",
    syntax: "run: npm ci --ignore-scripts --no-audit --no-fund",
    valid: false
  },
  {
    primary: "run: npm ci --ignore-scripts --no-audit --no-fund",
    syntax: "run: npm run build",
    valid: false
  }
];
for (const fixture of fixtures) {
  assert.equal(auditWorkflowSeparation(fixture.primary, fixture.syntax).length === 0,
    fixture.valid, "CI duplicate-work test fixture failed.");
}

const violations = auditWorkflowSeparation(primary, syntax);
assert.deepEqual(violations, [],
  "GitHub Actions CI duplication violations were found.\n" + violations.join("\n"));

console.log("GitHub Actions CI efficiency audit passed (one dependency install and one production build across the paired security workflows).");
