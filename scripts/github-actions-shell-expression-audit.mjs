import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

function inspectWorkflow(source) {
  const lines = source.split("\n");
  const violations = [];
  let runCount = 0;

  for (let index = 0; index < lines.length; index++) {
    const match = lines[index].match(/^(\s*)(?:-\s+)?(?:["']run["']|run):\s*(.*)$/);
    if (!match) continue;
    runCount++;

    const runIndent = match[1].length + (/^\s*-\s+/.test(lines[index]) ? 2 : 0);
    const body = [match[2]];
    for (let next = index + 1; next < lines.length; next++) {
      const line = lines[next];
      if (line.trim() && !/^\s*#/.test(line) &&
          line.match(/^\s*/)[0].length <= runIndent) break;
      body.push(line);
    }

    if (/\$\s*\{\s*\{[\s\S]*?\}\s*\}/.test(body.join("\n"))) {
      violations.push("line " + (index + 1) +
        " interpolates a GitHub Actions expression directly into a shell run block; pass untrusted values through an environment variable instead.");
    }
  }

  return { runCount, violations };
}

const expression = "$" + "{{ github.event.pull_request.title }}";
const fixtures = [
  { source: "steps:\n  - name: safe\n    shell: bash\n    run: echo safe\n", valid: true, count: 1 },
  { source: "steps:\n  - name: unsafe inline\n    shell: bash\n    run: echo " + expression + "\n", valid: false, count: 1 },
  { source: "steps:\n  - name: unsafe block\n    shell: bash\n    run: |\n      echo " + expression + "\n", valid: false, count: 1 },
  { source: "steps:\n  - name: safe environment mapping\n    env:\n      TITLE: " + expression + "\n    shell: bash\n    run: echo \"$TITLE\"\n", valid: true, count: 1 },
  { source: "steps:\n  - name: no command\n    uses: actions/checkout@abc\n", valid: true, count: 0 },
  { source: "steps:\n  - name: comment only\n    # run: echo " + expression + "\n    uses: actions/checkout@abc\n", valid: true, count: 0 }
];

for (let index = 0; index < fixtures.length; index++) {
  const result = inspectWorkflow(fixtures[index].source);
  assert.equal(result.runCount, fixtures[index].count,
    "Shell-expression fixture run count failed at case " + index + ".");
  assert.equal(result.violations.length === 0, fixtures[index].valid,
    "Shell-expression fixture failed at case " + index + ".");
}

const workflowRoot = ".github/workflows";
const files = readdirSync(workflowRoot).filter(name => /\.ya?ml$/i.test(name)).sort();
assert.ok(files.length > 0, "No GitHub Actions workflow files were found.");
const violations = [];
let totalRunSteps = 0;

for (const file of files) {
  const result = inspectWorkflow(readFileSync(join(workflowRoot, file), "utf8"));
  totalRunSteps += result.runCount;
  for (const issue of result.violations) {
    violations.push(".github/workflows/" + file + " " + issue);
  }
}

assert.ok(totalRunSteps > 0, "No shell run steps were found; audit cannot silently pass.");
assert.deepEqual(violations, [],
  "GitHub Actions shell-expression injection risks were found:\n" + violations.join("\n"));
console.log("GitHub Actions shell-expression audit passed (" + files.length +
  " workflows; " + totalRunSteps +
  " run steps checked; no direct Actions-expression interpolation in shell commands).");
