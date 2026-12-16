import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const workflowRoot = ".github/workflows";

function extractRunScripts(source) {
  const lines = source.split("\n");
  const scripts = [];
  for (let index = 0; index < lines.length; index++) {
    const match = lines[index].match(/^(\s*)(?:"run"|'run'|run):\s*(.*)$/);
    if (!match) continue;
    const indent = match[1].length;
    const value = match[2].trim();
    const blockScalar = value.match(/^([|>](?:[+-]?[1-9]?|[1-9][+-]?))(?:\s+#.*)?$/);
    if (blockScalar) {
      const body = [];
      let end = index + 1;
      while (end < lines.length) {
        const line = lines[end];
        const lineIndent = line.match(/^ */)[0].length;
        if (line.trim() && lineIndent <= indent) break;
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

function findUnsafeExpressions(script) {
  return [...script.matchAll(/\$\{\{[\s\S]*?\}\}/g)].map(match => match[0]);
}

function findUnsafeEnvironmentExpressions(source) {
  const lines = source.split("\n");
  const violations = [];
  let stepsIndent = null;
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index];
    const steps = line.match(/^(\\s*)(?:"steps"|'steps'|steps):\\s*(?:#.*)?$/);
    if (steps) { stepsIndent = steps[1].length; continue; }
    if (stepsIndent !== null && line.trim() && !/^\\s*#/.test(line) &&
        line.match(/^ */)[0].length <= stepsIndent) stepsIndent = null;
    const env = line.match(/^(\\s*)(?:"env"|'env'|env):\\s*(.*)$/);
    if (!env) continue;
    const envIndent = env[1].length;
    const values = [env[2]];
    let end = index + 1;
    while (end < lines.length) {
      const candidate = lines[end];
      if (candidate.trim() && !/^\\s*#/.test(candidate) &&
          candidate.match(/^ */)[0].length <= envIndent) break;
      values.push(candidate); end++;
    }
    const untrusted = values.flatMap(findUnsafeExpressions).filter(expression =>
      /(?:github\\.event(?:\\.|\\s)|github\\.head_ref\\b|inputs\\.)/.test(expression));
    if (untrusted.length && (stepsIndent === null || envIndent !== stepsIndent + 4)) {
      violations.push("line " + (index + 1) +
        " places untrusted event/input data outside a direct step-level env block.");
    }
  }
  return violations;
}

const expression = "$" + "{{ github.event.pull_request.title }}";
const fixture = [
  "steps:",
  "  - name: safe block",
  "    run: |",
  "      echo safe",
  "      node script.js",
  "  - name: unsafe block",
  "    run: |",
  "      echo " + expression,
  "  - name: quoted unsafe block",
  "    'run': |",
  "      echo " + expression,
  "  - name: explicit indentation block",
  "    run: |2-",
  "      echo " + expression,
  "  - name: explicit folded block",
  "    run: >2- # folded scalar with explicit indentation",
  "      echo " + expression,
  "  - name: unsafe inline",
  "    run: echo " + expression,
  "  - name: quoted unsafe inline",
  '    "run": echo ' + expression,
  "  - name: environment expression (not shell interpolation)",
  "    env:",
  "      REF: " + expression,
  "    run: echo \"$REF\""
].join("\n");
const fixtureScripts = extractRunScripts(fixture);
assert.equal(fixtureScripts.length, 8, "Run-script extraction must detect quoted, explicit-indentation, folded and inline commands.");
assert.equal(findUnsafeExpressions(fixtureScripts[0].source).length, 0);
assert.equal(findUnsafeExpressions(fixtureScripts[1].source).length, 1);
assert.equal(findUnsafeExpressions(fixtureScripts[2].source).length, 1);
assert.equal(findUnsafeExpressions(fixtureScripts[3].source).length, 1);
assert.equal(findUnsafeExpressions(fixtureScripts[4].source).length, 1,
  "Explicit-indentation folded block must be scanned.");
assert.equal(findUnsafeExpressions(fixtureScripts[5].source).length, 1);
assert.equal(findUnsafeExpressions(fixtureScripts[6].source).length, 1);
assert.equal(findUnsafeExpressions(fixtureScripts[7].source).length, 0,
  "Expressions in env mappings must not be mistaken for shell interpolation.");

const environmentScopeFixtures = [
  { source: "env:\\n  TITLE: " + expression + "\\njobs:\\n", valid: false },
  { source: "jobs:\\n  build:\\n    env:\\n      TITLE: " + expression + "\\n    steps:\\n      - run: echo safe\\n", valid: false },
  { source: "jobs:\\n  build:\\n    steps:\\n      - name: safe transfer\\n        env:\\n          TITLE: " + expression + "\\n        run: echo safe\\n", valid: true },
  { source: "jobs:\\n  build:\\n    steps:\\n      - name: nested mapping\\n        with:\\n          env:\\n            TITLE: " + expression + "\\n", valid: false },
  { source: "jobs:\\n  build:\\n    steps:\\n      - name: static env\\n        env:\\n          TITLE: fixed text\\n        run: echo safe\\n", valid: true }
];
for (const fixture of environmentScopeFixtures) {
  assert.equal(findUnsafeEnvironmentExpressions(fixture.source).length === 0, fixture.valid,
    "Untrusted environment scope fixture failed.");
}

const workflowFiles = readdirSync(workflowRoot).filter(name => /\.ya?ml$/i.test(name)).sort();
assert.ok(workflowFiles.length > 0, "No GitHub Actions workflow files were found.");
const violations = [];
let checkedScripts = 0;
for (const file of workflowFiles) {
  const source = readFileSync(join(workflowRoot, file), "utf8");
  for (const issue of findUnsafeEnvironmentExpressions(source)) {
    violations.push(file + " " + issue);
  }
  for (const script of extractRunScripts(source)) {
    checkedScripts++;
    for (const unsafe of findUnsafeExpressions(script.source)) {
      violations.push(file + ":" + script.line +
        " interpolates a GitHub Actions expression directly into a shell run script (" +
        unsafe.replace(/\s+/g, " ").slice(0, 120) +
        "). Pass context values through step-level env instead.");
    }
  }
}
assert.ok(checkedScripts > 0, "No GitHub Actions run scripts were found; audit cannot silently pass.");
assert.deepEqual(violations, [],
  "GitHub Actions shell-context interpolation violations were found.\n" + violations.join("\n"));
console.log("GitHub Actions shell-context interpolation audit passed (" +
  workflowFiles.length + " workflows; " + checkedScripts + " run scripts).");
