import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

function cachePolicy(block) {
  return /^\s*package-manager-cache:\s*false\s*(?:#.*)?$/m.test(block);
}

const fixtures = [
  { block: "with:\n  node-version: 22\n  package-manager-cache: false", valid: true },
  { block: "with:\n  node-version: 22", valid: false },
  { block: "with:\n  package-manager-cache: true", valid: false }
];
for (const fixture of fixtures) {
  assert.equal(cachePolicy(fixture.block), fixture.valid,
    "GitHub Actions setup-node cache policy self-test failed.");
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

    const match = lines[index].match(/^(\s*)uses:\s*actions\/setup-node@/i);
    if (!match) continue;
    setupNodeCount++;
    const indent = match[1].length;
    let end = index + 1;
    while (end < lines.length) {
      const line = lines[end];
      if (line.trim() && line.match(/^ */)[0].length <= indent && /^\s*-\s/.test(line)) break;
      end++;
    }
    const block = lines.slice(index + 1, end).join("\n");
    if (!cachePolicy(block)) {
      violations.push(path + ":" + (index + 1) +
        " must explicitly set package-manager-cache: false.");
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
