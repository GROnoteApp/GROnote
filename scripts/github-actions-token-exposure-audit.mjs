import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

function inspectTokenExposure(source) {
  const lines = source.split("\n");
  const issues = [];
  const jobsIndex = lines.findIndex(line => /^jobs:\s*$/.test(line));
  if (jobsIndex < 0) return ["workflow must declare jobs."];
  const jobs = [];
  for (let index = jobsIndex + 1; index < lines.length; index++) {
    const match = lines[index].match(/^  ([A-Za-z0-9_-]+):\s*$/);
    if (match) jobs.push({ name: match[1], start: index });
  }
  for (let jobIndex = 0; jobIndex < jobs.length; jobIndex++) {
    const job = jobs[jobIndex];
    const end = jobIndex + 1 < jobs.length ? jobs[jobIndex + 1].start : lines.length;
    const block = lines.slice(job.start, end);
    for (let index = 0; index < block.length; index++) {
      if (!/^ {4,}-\s/.test(block[index])) continue;
      const stepIndent = block[index].match(/^ */)[0].length;
      let stepEnd = index + 1;
      while (stepEnd < block.length) {
        const line = block[stepEnd];
        if (line.trim() && line.match(/^ */)[0].length <= stepIndent && /^\s*-\s/.test(line)) break;
        stepEnd++;
      }
      const step = block.slice(index, stepEnd).join("\n");
      const tokenReference = /(?:GITHUB_TOKEN|GH_TOKEN)\s*:\s*\$\{\{\s*secrets\.GITHUB_TOKEN\s*\}\}/i.test(step);
      if (tokenReference && /^\s*-?\s*uses:/m.test(step)) {
        issues.push("job " + job.name + " exposes the repository token to an action step; keep credentials in a narrowly scoped run step.");
      }
      if (tokenReference && !/^\s*run:/m.test(step)) {
        issues.push("job " + job.name + " exposes the repository token outside a shell run step.");
      }
      if (/^\s*(?:GITHUB_TOKEN|GH_TOKEN)\s*:\s*\$\{\{\s*github\.token\s*\}\}/im.test(step) &&
          /^\s*-?\s*uses:/m.test(step)) {
        issues.push("job " + job.name + " passes github.token to an action step.");
      }
      index = stepEnd - 1;
    }
  }
  return issues;
}

const token = "${{ secrets.GITHUB_TOKEN }}";
const fixtures = [
  { source: "jobs:\n  commit:\n    steps:\n      - name: push\n        env:\n          GH_TOKEN: " + token + "\n        run: git push", valid: true },
  { source: "jobs:\n  deploy:\n    steps:\n      - uses: third-party/action@0123456789abcdef0123456789abcdef01234567\n        env:\n          GH_TOKEN: " + token, valid: false },
  { source: "jobs:\n  deploy:\n    steps:\n      - uses: trusted/action@0123456789abcdef0123456789abcdef01234567\n        with:\n          token: ${{ github.token }}", valid: true },
  { source: "jobs:\n  inspect:\n    steps:\n      - name: no token\n        run: echo safe", valid: true }
];
for (const fixture of fixtures) {
  assert.equal(inspectTokenExposure(fixture.source).length === 0, fixture.valid,
    "GitHub Actions token-exposure fixture failed.");
}

const root = ".github/workflows";
const files = readdirSync(root).filter(name => /\.ya?ml$/i.test(name)).sort();
assert.ok(files.length > 0, "No workflow files found.");
const issues = [];
let checkedJobs = 0;
for (const file of files) {
  const path = join(root, file);
  const source = readFileSync(path, "utf8");
  checkedJobs += (source.match(/^  [A-Za-z0-9_-]+:\s*$/gm) || []).length;
  for (const issue of inspectTokenExposure(source)) issues.push(path + ": " + issue);
}
assert.ok(checkedJobs > 0, "No workflow jobs found; audit cannot silently pass.");
assert.deepEqual(issues, [], "GitHub Actions token exposure violations found:\n" + issues.join("\n"));
console.log("GitHub Actions token exposure audit passed (" + files.length +
  " workflows; " + checkedJobs + " jobs; repository tokens are not exposed to action steps).");
