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
    const indent = match[1].length + (/^\s*-\s+/.test(lines[index]) ? 2 : 0);
    let previous = index - 1;
    while (previous >= 0 && (!lines[previous].trim() || /^\s*#/.test(lines[previous]))) previous--;
    const shell = previous >= 0
      ? lines[previous].match(/^(\s*)(?:["']shell["']|shell):\s*(.*?)\s*$/)
      : null;
    if (!shell || shell[1].length !== indent || shell[2].replace(/^["']|["']$/g, "") !== "bash") {
      violations.push("line " + (index + 1) +
        " must declare shell: bash immediately before its run: command.");
    }
  }
  return { runCount, violations };
}

const fixtures = [
  { source: "steps:\n  - name: safe\n    shell: bash\n    run: echo safe\n", valid: true, count: 1 },
  { source: "steps:\n  - name: missing shell\n    run: echo unsafe\n", valid: false, count: 1 },
  { source: "steps:\n  - name: wrong shell\n    shell: sh\n    run: echo unsafe\n", valid: false, count: 1 },
  { source: "steps:\n  - name: no command\n    uses: actions/checkout@abc\n", valid: true, count: 0 },
  { source: "steps:\n  - name: commented\n    # shell: bash\n    run: echo unsafe\n", valid: false, count: 1 },
  { source: "steps:\n  - name: quoted keys\n    'shell': 'bash'\n    'run': echo safe\n", valid: true, count: 1 }
];
for (let index = 0; index < fixtures.length; index++) {
  const result = inspectWorkflow(fixtures[index].source);
  assert.equal(result.runCount, fixtures[index].count, "Run-step fixture count failed at case " + index);
  assert.equal(result.violations.length === 0, fixtures[index].valid,
    "Explicit shell fixture failed at case " + index);
}

const workflowRoot = ".github/workflows";
const files = readdirSync(workflowRoot).filter(name => /\.ya?ml$/i.test(name)).sort();
assert.ok(files.length > 0, "No workflow files were found; audit cannot silently pass.");
const violations = [];
let totalRunSteps = 0;
for (const file of files) {
  const result = inspectWorkflow(readFileSync(join(workflowRoot, file), "utf8"));
  totalRunSteps += result.runCount;
  for (const issue of result.violations) violations.push(file + " " + issue);
}
assert.ok(totalRunSteps > 0, "No run steps were found; audit cannot silently pass.");
assert.deepEqual(violations, [],
  "GitHub Actions run steps without an explicit Bash shell were found:\n" + violations.join("\n"));
console.log("GitHub Actions explicit-shell audit passed (" + files.length +
  " workflows; " + totalRunSteps + " run steps; each explicitly uses Bash).");
