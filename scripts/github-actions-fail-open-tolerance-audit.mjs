import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

function parseKey(line) {
  const normalized = line.replace(/^(\s*)-\s+/, "$1");
  const match = normalized.match(/^(\s*)(?:"([^"]+)"|'([^']+)'|([A-Za-z0-9_-]+)):\s*(.*?)\s*$/);
  if (!match) return null;
  let value = match[5].trim();
  if ((value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))) value = value.slice(1, -1);
  return { indent: match[1].length, key: match[2] ?? match[3] ?? match[4], value };
}

function inspectWorkflow(source) {
  const issues = [];
  const lines = source.split("\n");
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index];
    if (!line.trim() || /^\s*#/.test(line)) continue;
    const entry = parseKey(line);
    if (!entry || entry.key !== "continue-on-error") continue;
    const value = entry.value.replace(/\s+#.*$/, "").trim().toLowerCase();
    if (value !== "false") {
      issues.push("line " + (index + 1) +
        " uses continue-on-error with a value other than explicit false.");
    }
  }
  return issues;
}

const expression = "$" + "{{ matrix.experimental }}";
const alwaysExpression = "$" + "{{ always() }}";
const fixtures = [
  { source: "jobs:\n  build:\n    steps:\n      - run: npm test\n", valid: true },
  { source: "jobs:\n  build:\n    continue-on-error: false\n", valid: true },
  { source: "jobs:\n  build:\n    continue-on-error: true\n", valid: false },
  { source: "jobs:\n  build:\n    steps:\n      - name: test\n        continue-on-error: true\n", valid: false },
  { source: "jobs:\n  build:\n    steps:\n      - continue-on-error: " + expression + "\n", valid: false },
  { source: "jobs:\n  build:\n    'continue-on-error': 'false'\n", valid: true },
  { source: "jobs:\n  build:\n    continue-on-error: false # explicitly fail closed\n", valid: true },
  { source: "jobs:\n  build:\n    continue-on-error: false\n    steps:\n      - continue-on-error: true\n", valid: false },
  { source: "jobs:\n  build:\n    continue-on-error: " + alwaysExpression + "\n", valid: false }
];
for (let index = 0; index < fixtures.length; index++) {
  assert.equal(inspectWorkflow(fixtures[index].source).length === 0, fixtures[index].valid,
    "GitHub Actions fail-open tolerance fixture failed at case " + index + ".");
}

const workflowRoot = ".github/workflows";
const workflowFiles = readdirSync(workflowRoot)
  .filter(name => /\.ya?ml$/i.test(name))
  .sort();
assert.ok(workflowFiles.length > 0, "No GitHub Actions workflow files were found.");
const violations = [];
let checkedDeclarations = 0;
for (const file of workflowFiles) {
  const source = readFileSync(join(workflowRoot, file), "utf8");
  checkedDeclarations += source.split("\n").filter(line =>
    /^\s*(?:"continue-on-error"|'continue-on-error'|continue-on-error):/.test(line)).length;
  for (const issue of inspectWorkflow(source)) {
    violations.push(".github/workflows/" + file + " " + issue);
  }
}
assert.deepEqual(violations, [],
  "GitHub Actions fail-open error-tolerance settings were found:\n" + violations.join("\n"));
console.log("GitHub Actions fail-open tolerance audit passed (" +
  workflowFiles.length + " workflows; " + checkedDeclarations +
  " explicit continue-on-error declarations; only explicit false values are permitted).");
