import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

function parseKey(line) {
  const match = line.match(/^(\s*)(?:-\s*)?(?:"([^"]+)"|'([^']+)'|([A-Za-z0-9_-]+)):\s*(.*?)\s*$/);
  if (!match) return null;
  return {
    indent: match[1].length,
    key: match[2] ?? match[3] ?? match[4],
    value: match[5].replace(/\s+#.*$/, "").trim()
  };
}

function inspectCheckoutStep(lines, start, end) {
  const step = lines.slice(start, end);
  const uses = step.map((line, index) => ({ ...parseKey(line), index }))
    .filter(entry => entry?.key === "uses" && entry.indent === 8);
  if (!uses.some(entry => /^actions\/checkout@/i.test(entry.value))) return [];
  const issues = [];
  const withEntries = step.map((line, index) => ({ ...parseKey(line), index }))
    .filter(entry => entry?.key === "with" && entry.indent === 8);
  if (withEntries.length !== 1 || withEntries[0].value !== "") {
    return ["checkout step must declare exactly one explicit with mapping."];
  }
  const withIndex = withEntries[0].index;
  let withEnd = step.length;
  for (let index = withIndex + 1; index < step.length; index++) {
    const entry = parseKey(step[index]);
    if (step[index].trim() && entry && entry.indent <= 8) {
      withEnd = index;
      break;
    }
    if (step[index].trim() && !entry && step[index].match(/^\s*/)[0].length <= 8) {
      withEnd = index;
      break;
    }
  }
  const credentials = step.slice(withIndex + 1, withEnd)
    .map(parseKey)
    .filter(entry => entry?.key === "persist-credentials" && entry.indent === 10);
  if (credentials.length !== 1 || credentials[0].value.toLowerCase() !== "false") {
    issues.push("actions/checkout must explicitly set persist-credentials: false.");
  }
  return issues;
}

function inspectWorkflow(source) {
  const lines = source.split("\n");
  const issues = [];
  let checkoutCount = 0;
  for (let index = 0; index < lines.length; index++) {
    if (!/^ {6}-\s/.test(lines[index])) continue;
    let end = index + 1;
    while (end < lines.length && (!/^ {6}-\s/.test(lines[end]) || /^ {8,}/.test(lines[end]))) end++;
    const stepIssues = inspectCheckoutStep(lines, index, end);
    const isCheckout = lines.slice(index, end).some(line => /^ {8}uses:\s*actions\/checkout@/i.test(line));
    if (isCheckout) checkoutCount++;
    for (const issue of stepIssues) issues.push("step " + (index + 1) + ": " + issue);
    index = end - 1;
  }
  return { checkoutCount, issues };
}

const fixtures = [
  { source: "jobs:\n  build:\n    steps:\n      - name: Checkout\n        uses: actions/checkout@0123456789012345678901234567890123456789\n        with:\n          persist-credentials: false", valid: true },
  { source: "jobs:\n  build:\n    steps:\n      - name: Checkout\n        uses: actions/checkout@0123456789012345678901234567890123456789\n        with:\n          persist-credentials: true", valid: false },
  { source: "jobs:\n  build:\n    steps:\n      - name: Checkout\n        uses: actions/checkout@0123456789012345678901234567890123456789\n        with:\n          fetch-depth: 1", valid: false },
  { source: "jobs:\n  build:\n    steps:\n      - name: Checkout\n        uses: actions/checkout@0123456789012345678901234567890123456789\n        with:\n          persist-credentials: false\n          persist-credentials: true", valid: false },
  { source: "jobs:\n  build:\n    steps:\n      - uses: actions/setup-node@0123456789012345678901234567890123456789\n        with:\n          node-version: 22", valid: true }
];
for (const fixture of fixtures) {
  const result = inspectWorkflow(fixture.source);
  assert.equal(result.issues.length === 0, fixture.valid,
    "GitHub Actions checkout credential persistence fixture failed.");
}

const root = ".github/workflows";
const files = readdirSync(root).filter(name => /\.ya?ml$/i.test(name)).sort();
assert.ok(files.length > 0, "No GitHub Actions workflow files found.");
let checkoutCount = 0;
const issues = [];
for (const name of files) {
  const path = join(root, name);
  const result = inspectWorkflow(readFileSync(path, "utf8"));
  checkoutCount += result.checkoutCount;
  for (const issue of result.issues) issues.push(path + ": " + issue);
}
assert.ok(checkoutCount > 0, "No actions/checkout steps found; audit cannot silently pass.");
assert.deepEqual(issues, [],
  "GitHub Actions checkout credential persistence violations found:\n" + issues.join("\n"));
console.log("GitHub Actions checkout credential persistence audit passed (" +
  files.length + " workflows; " + checkoutCount +
  " checkout steps explicitly disable persisted credentials).");
