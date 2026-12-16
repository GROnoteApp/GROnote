import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

function extractRunScripts(source) {
  const lines = source.split("\n");
  const scripts = [];
  for (let index = 0; index < lines.length; index++) {
    const match = lines[index].match(/^(\s*)(?:"run"|'run'|run):\s*(.*)$/);
    if (!match) continue;
    const indent = match[1].length;
    const value = match[2].trim();
    if (/^[|>][+-]?\s*(?:#.*)?$/.test(value)) {
      const body = [];
      let end = index + 1;
      while (end < lines.length) {
        const line = lines[end];
        if (line.trim() && line.match(/^ */)[0].length <= indent) break;
        body.push(line);
        end++;
      }
      scripts.push({ line: index + 1, source: body.join("\n") });
      index = end - 1;
    } else {
      scripts.push({ line: index + 1, source: value });
    }
  }
  return scripts;
}

function inspectNpmInstallCommands(source) {
  const issues = [];
  const lines = source.split("\n");
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index].replace(/^\s*#.*$/, "");
    if (!/\bnpm\s+(?:ci|install|i|add|exec)\b|\bnpx\b/.test(line)) continue;
    if (/\bnpx\b|\bnpm\s+(?:install|i|add|exec)\b/.test(line)) {
      issues.push("line " + (index + 1) +
        " uses a package command that can resolve or execute packages outside the lockfile; use reviewed npm ci instead.");
      continue;
    }
    const ci = line.match(/\bnpm\s+ci\b([^\n;&|]*)/);
    if (!ci || !/(?:^|\s)--ignore-scripts(?:\s|$)/.test(ci[1])) {
      issues.push("line " + (index + 1) +
        " must install locked dependencies with npm ci --ignore-scripts.");
    }
  }
  return issues;
}

const fixtures = [
  { source: "npm ci --ignore-scripts --no-audit --no-fund", valid: true },
  { source: "npm ci --no-audit --no-fund", valid: false },
  { source: "npm install --ignore-scripts", valid: false },
  { source: "npm i --ignore-scripts", valid: false },
  { source: "npm add package", valid: false },
  { source: "npx some-tool", valid: false },
  { source: "npm exec some-tool", valid: false },
  { source: "npm audit --audit-level=moderate", valid: true },
  { source: "npm run build", valid: true },
  { source: "# npm install package", valid: true },
  { source: "echo 'npm install is not a command'", valid: false }
];
for (const fixture of fixtures) {
  assert.equal(inspectNpmInstallCommands(fixture.source).length === 0, fixture.valid,
    "GitHub Actions npm lifecycle policy fixture failed for: " + fixture.source);
}

const root = ".github/workflows";
const files = readdirSync(root).filter(name => /\.ya?ml$/i.test(name)).sort();
assert.ok(files.length > 0, "No GitHub Actions workflows found.");
const violations = [];
let checkedScripts = 0;
let lockedInstallCount = 0;
for (const file of files) {
  const source = readFileSync(join(root, file), "utf8");
  for (const script of extractRunScripts(source)) {
    checkedScripts++;
    const issues = inspectNpmInstallCommands(script.source);
    for (const issue of issues) violations.push(file + ":" + script.line + " " + issue);
    lockedInstallCount += (script.source.match(/\bnpm\s+ci\b[^\n;&|]*--ignore-scripts/g) || []).length;
  }
}
assert.ok(checkedScripts > 0, "No workflow run scripts found; audit cannot silently pass.");
assert.ok(lockedInstallCount > 0, "No locked npm ci --ignore-scripts install was found.");
assert.deepEqual(violations, [],
  "GitHub Actions package-install lifecycle violations found:\n" + violations.join("\n"));
console.log("GitHub Actions package-install lifecycle audit passed (" +
  files.length + " workflows; " + checkedScripts +
  " run scripts; package installs are lockfile-based and lifecycle scripts are disabled).");
