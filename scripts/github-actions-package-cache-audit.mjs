import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

function yamlEntry(line) {
  const match = line.match(/^(\s*)(?:-\s*)?(?:"([^"]+)"|'([^']+)'|([A-Za-z0-9_-]+)):\s*(.*?)\s*$/);
  if (!match) return null;
  return {
    indent: match[1].length,
    key: match[2] ?? match[3] ?? match[4],
    value: match[5].replace(/\s+#.*$/, "").trim()
  };
}

function hasDisabledPackageManagerCache(stepLines, stepIndent) {
  const withBlocks = stepLines.flatMap((line, index) => {
    const entry = yamlEntry(line);
    return entry?.indent === stepIndent && entry.key === "with" ? [{ index, value: entry.value }] : [];
  });
  if (withBlocks.length !== 1 || withBlocks[0].value !== "") return false;
  const values = [];
  for (let index = withBlocks[0].index + 1; index < stepLines.length; index++) {
    const line = stepLines[index];
    if (!line.trim() || /^\s*#/.test(line)) continue;
    const entry = yamlEntry(line);
    if (!entry) continue;
    if (entry.indent <= stepIndent) break;
    if (entry.indent === stepIndent + 2 && entry.key === "package-manager-cache") {
      values.push(entry.value);
    }
  }
  // YAML booleans must be actual unquoted false scalars, not the string "false".
  return values.length === 1 && values[0] === "false";
}

function actionUse(line) {
  const entry = yamlEntry(line);
  return entry?.key === "uses" ? entry.value.replace(/^(['"])(.*)\1$/, "$2") : null;
}

const fixtures = [
  { lines: ["      uses: actions/setup-node@v4", "      with:", "        node-version: 22", "        package-manager-cache: false"], valid: true },
  { lines: ['      "uses": "actions/setup-node@v4"', '      "with":', '        "node-version": 22', '        "package-manager-cache": false'], valid: true },
  { lines: ["      'uses': 'actions/setup-node@v4'", "      'with':", "        'package-manager-cache': false"], valid: true },
  { lines: ["      uses: actions/setup-node@v4", "      with:", "        node-version: 22"], valid: false },
  { lines: ["      uses: actions/setup-node@v4", "      with:", "        package-manager-cache: true"], valid: false },
  { lines: ["      uses: actions/setup-node@v4", "      env:", "        package-manager-cache: false", "      with:", "        node-version: 22"], valid: false },
  { lines: ["      uses: actions/setup-node@v4", "      run: |", "        package-manager-cache: false", "      with:", "        node-version: 22"], valid: false },
  { lines: ["      uses: actions/setup-node@v4", "      with:", "        node-version: 22", "        nested:", "          package-manager-cache: false"], valid: false },
  { lines: ["      uses: actions/setup-node@v4", "      with:", "        package-manager-cache: false", "        package-manager-cache: true"], valid: false },
  { lines: ["      uses: actions/setup-node@v4", "      with:", "        package-manager-cache: 'false'"], valid: false },
  { lines: ["      uses: actions/setup-node@v4", "      with:", "        package-manager-cache: false", "      env:", "        SAFE: true"], valid: true },
  { lines: ["      uses: actions/setup-node@v4", "      with:", "        package-manager-cache: false", "      'with':", "        package-manager-cache: false"], valid: false }
];
for (const fixture of fixtures) {
  assert.equal(hasDisabledPackageManagerCache(fixture.lines, 6), fixture.valid,
    "GitHub Actions setup-node cache policy structural self-test failed.");
}
assert.equal(actionUse('      "uses": "actions/cache@v4"'), "actions/cache@v4",
  "Quoted actions/cache declarations must be recognised.");
assert.equal(actionUse("      'uses': 'actions/setup-node@v4'"), "actions/setup-node@v4",
  "Quoted setup-node declarations must be recognised.");

const workflowRoot = ".github/workflows";
const workflowFiles = readdirSync(workflowRoot).filter(name => /\.ya?ml$/i.test(name)).sort();
const violations = [];
let setupNodeCount = 0;
let explicitCacheCount = 0;

for (const file of workflowFiles) {
  const path = join(workflowRoot, file);
  const lines = readFileSync(path, "utf8").split("\n");
  for (let index = 0; index < lines.length; index++) {
    const reference = actionUse(lines[index]);
    if (!reference) continue;
    if (/^actions\/cache(?:\/|@)/i.test(reference)) {
      violations.push(path + ":" + (index + 1) +
        " uses actions/cache without a dedicated cache trust-boundary review.");
    }
    if (!/^actions\/setup-node@/i.test(reference)) continue;
    setupNodeCount++;
    const indent = yamlEntry(lines[index]).indent;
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
  " setup-node steps explicitly disable implicit caching; quoted action keys checked).");
