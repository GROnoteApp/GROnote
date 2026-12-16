import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

function hasDisabledPackageManagerCache(stepLines, stepIndent) {
  const withBlocks = [];
  for (let index = 0; index < stepLines.length; index++) {
    const match = stepLines[index].match(/^( *)with:\s*(?:#.*)?$/);
    if (match && match[1].length === stepIndent + 2) withBlocks.push(index);
  }
  if (withBlocks.length !== 1) return false;
  const withIndex = withBlocks[0];
  const withIndent = stepIndent + 2;
  const values = [];
  for (let index = withIndex + 1; index < stepLines.length; index++) {
    const line = stepLines[index];
    if (!line.trim() || /^\s*#/.test(line)) continue;
    const indent = line.match(/^ */)[0].length;
    if (indent <= withIndent) break;
    if (indent !== withIndent + 2) continue;
    const match = line.match(/^ *package-manager-cache:\s*(.*?)\s*(?:#.*)?$/);
    if (match) values.push(match[1].trim());
  }
  return values.length === 1 && values[0] === "false";
}

const fixtures = [
  { lines: ["      uses: actions/setup-node@v4", "      with:", "        node-version: 22", "        package-manager-cache: false"], valid: true },
  { lines: ["      uses: actions/setup-node@v4", "      with:", "        node-version: 22"], valid: false },
  { lines: ["      uses: actions/setup-node@v4", "      with:", "        package-manager-cache: true"], valid: false },
  { lines: ["      uses: actions/setup-node@v4", "      env:", "        package-manager-cache: false", "      with:", "        node-version: 22"], valid: false },
  { lines: ["      uses: actions/setup-node@v4", "      run: |", "        package-manager-cache: false", "      with:", "        node-version: 22"], valid: false },
  { lines: ["      uses: actions/setup-node@v4", "      with:", "        node-version: 22", "        nested:", "          package-manager-cache: false"], valid: false },
  { lines: ["      uses: actions/setup-node@v4", "      with:", "        package-manager-cache: false", "        package-manager-cache: true"], valid: false },
  { lines: ["      uses: actions/setup-node@v4", "      with:", "        package-manager-cache: false", "      env:", "        SAFE: true"], valid: true }
];
for (const fixture of fixtures) {
  assert.equal(hasDisabledPackageManagerCache(fixture.lines, 6), fixture.valid,
    "GitHub Actions setup-node cache policy structural self-test failed.");
}

const workflowRoot = ".github/workflows";
const workflowFiles = readdirSync(workflowRoot).filter(name => /\.ya?ml$/i.test(name)).sort();
const violations = [];
let setupNodeCount = 0;
let explicitCacheCount = 0;

for (const file of workflowFiles) {
  const path = join(workflowRoot, file);
  const lines = readFileSync(path, "utf8").split("\n");
  for (let index = 0; index < lines.length; index++) {
    if (/^\s*uses:\s*actions\/cache(?:\/|@)/i.test(lines[index])) {
      violations.push(path + ":" + (index + 1) +
        " uses actions/cache without a dedicated cache trust-boundary review.");
    }
    const match = lines[index].match(/^( *)uses:\s*actions\/setup-node@/i);
    if (!match) continue;
    setupNodeCount++;
    const indent = match[1].length;
    let end = index + 1;
    while (end < lines.length) {
      const line = lines[end];
      if (line.trim() && line.match(/^ */)[0].length <= indent && /^\s*-\s/.test(line)) break;
      end++;
    }
    if (!hasDisabledPackageManagerCache(lines.slice(index, end), indent)) {
      violations.push(path + ":" + (index + 1) +
        " must set package-manager-cache: false exactly once inside the setup-node with block.");
    } else {
      explicitCacheCount++;
    }
  }
}

assert.ok(workflowFiles.length > 0, "No GitHub Actions workflow files were found.");
assert.ok(setupNodeCount > 0, "No setup-node steps were found; audit cannot silently pass an empty set.");
assert.equal(explicitCacheCount, setupNodeCount,
  "Every setup-node step must explicitly disable implicit package-manager caching.");
assert.deepEqual(violations, [],
  "GitHub Actions package-cache boundary violations were found.\n" + violations.join("\n"));

console.log("GitHub Actions package-cache boundary audit passed (" +
  workflowFiles.length + " workflows; " + setupNodeCount +
  " setup-node steps explicitly disable implicit caching).");
