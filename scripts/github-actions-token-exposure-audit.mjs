import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

function parseYamlKeyValue(line) {
  const match = line.match(/^(\s*)(?:-\s*)?(?:"([^"]+)"|'([^']+)'|([A-Za-z0-9_-]+)):\s*(.*?)\s*$/);
  if (!match) return null;
  let value = match[5].replace(/\s+#.*$/, "").trim();
  if ((value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))) value = value.slice(1, -1);
  return { indent: match[1].length, key: match[2] ?? match[3] ?? match[4], value };
}

function directEntries(lines, indent, key) {
  return lines.map((line, index) => ({ ...parseYamlKeyValue(line), index }))
    .filter(entry => entry.indent === indent && entry.key === key);
}

function inspectTokenExposure(source) {
  const lines = source.split("\n");
  const issues = [];
  const jobsIndices = lines.flatMap((line, index) => {
    const entry = parseYamlKeyValue(line);
    return entry?.indent === 0 && entry.key === "jobs" && entry.value === "" ? [index] : [];
  });
  if (jobsIndices.length !== 1) return ["workflow must declare exactly one top-level jobs mapping."];
  const jobs = [];
  for (let index = jobsIndices[0] + 1; index < lines.length; index++) {
    if (/^[^\s#][^:]*:/.test(lines[index])) break;
    const entry = parseYamlKeyValue(lines[index]);
    if (entry?.indent === 2 && entry.value === "") jobs.push({ name: entry.key, start: index });
  }
  if (jobs.length === 0) return ["workflow must declare at least one job."];

  const allowedTokenLines = new Set();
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
      const step = block.slice(index, stepEnd);
      const stepKeys = step.map(parseYamlKeyValue);
      const stepEntries = stepKeys.map((entry, offset) => ({ ...entry, offset }));
      const uses = stepEntries.filter(entry => entry?.indent === stepIndent + 2 && entry.key === "uses");
      const runs = stepEntries.filter(entry => entry?.indent === stepIndent + 2 && entry.key === "run");
      const envs = stepEntries.filter(entry => entry?.indent === stepIndent + 2 && entry.key === "env");
      const tokenEntries = stepEntries.filter(entry =>
        /^(?:GITHUB_TOKEN|GH_TOKEN)$/i.test(entry?.key || ""));
      if (tokenEntries.length) {
        const envIndex = envs.length === 1 ? envs[0].offset : -1;
        const allowed = tokenEntries.length === 1 && envs.length === 1 &&
          runs.length === 1 && uses.length === 0 &&
          tokenEntries[0].indent === stepIndent + 4 &&
          tokenEntries[0].offset > envIndex &&
          tokenEntries[0].value === "\u0024{{ secrets.GITHUB_TOKEN }}";
        if (!allowed) {
          issues.push("job " + job.name + " must scope repository credentials to one direct env entry on a run-only step.");
        } else {
          allowedTokenLines.add(job.start + index + tokenEntries[0].offset);
        }
      }
      if (uses.length && tokenEntries.length) {
        issues.push("job " + job.name + " exposes the repository token to an action step.");
      }
      index = stepEnd - 1;
    }
  }

  // Catch workflow-level and job-level token declarations that are inherited by
  // steps and therefore sit outside the step-local scan above.
  for (let index = 0; index < lines.length; index++) {
    const entry = parseYamlKeyValue(lines[index]);
    if (!/^(?:GITHUB_TOKEN|GH_TOKEN)$/i.test(entry?.key || "")) continue;
    if (!allowedTokenLines.has(index)) {
      issues.push("repository token declaration must not appear outside a direct run-step env mapping.");
    }
  }
  return issues;
}

const token = "\u0024{{ secrets.GITHUB_TOKEN }}";
const fixtures = [
  { source: "jobs:\n  commit:\n    steps:\n      - name: push\n        env:\n          GH_TOKEN: " + token + "\n        run: git push", valid: true },
  { source: "jobs:\n  commit:\n    steps:\n      - name: push\n        'env':\n          'GH_TOKEN': " + token + "\n        'run': git push", valid: true },
  { source: "env:\n  GH_TOKEN: " + token + "\njobs:\n  commit:\n    steps:\n      - run: git push", valid: false },
  { source: "jobs:\n  commit:\n    env:\n      GH_TOKEN: " + token + "\n    steps:\n      - run: git push", valid: false },
  { source: "jobs:\n  commit:\n    steps:\n      - name: push\n        with:\n          GH_TOKEN: " + token + "\n        run: git push", valid: false },
  { source: "jobs:\n  commit:\n    steps:\n      - name: push\n        env:\n          nested:\n            GH_TOKEN: " + token + "\n        run: git push", valid: false },
  { source: "jobs:\n  commit:\n    steps:\n      - name: push\n        env:\n          GH_TOKEN: " + token + "\n          GITHUB_TOKEN: " + token + "\n        run: git push", valid: false },
  { source: "jobs:\n  deploy:\n    steps:\n      - uses: third-party/action@0123456789abcdef0123456789abcdef01234567\n        env:\n          GH_TOKEN: " + token, valid: false },
  { source: "jobs:\n  deploy:\n    steps:\n      - uses: trusted/action@0123456789abcdef0123456789abcdef01234567\n        with:\n          token: \u0024{{ github.token }}", valid: true },
  { source: "jobs:\n  inspect:\n    steps:\n      - name: no token\n        run: echo safe", valid: true },
  { source: "'jobs':\n  'commit':\n    steps:\n      - name: push\n        env:\n          'GH_TOKEN': " + token + "\n        'run': git push", valid: true },
  { source: "jobs:\n  deploy:\n    steps:\n      - 'uses': 'third-party/action@0123456789abcdef0123456789abcdef01234567'\n        env:\n          'GITHUB_TOKEN': " + token, valid: false }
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
  checkedJobs += (source.match(/^  (?:"([A-Za-z0-9_-]+)"|'([A-Za-z0-9_-]+)'|([A-Za-z0-9_-]+)):\s*$/gm) || []).length;
  for (const issue of inspectTokenExposure(source)) issues.push(path + ": " + issue);
}
assert.ok(checkedJobs > 0, "No workflow jobs found; audit cannot silently pass.");
assert.deepEqual(issues, [], "GitHub Actions token exposure violations found:\n" + issues.join("\n"));
console.log("GitHub Actions token exposure audit passed (" + files.length +
  " workflows; " + checkedJobs + " jobs; repository credentials are restricted to direct run-step env mappings).");
