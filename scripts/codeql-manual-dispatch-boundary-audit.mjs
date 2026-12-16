import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

function parseEntry(line) {
  const match = line.match(/^(\s*)(?:"([^"]+)"|'([^']+)'|([A-Za-z0-9_-]+)):\s*(.*?)\s*$/);
  if (!match) return null;
  let value = match[5];
  if ((value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))) value = value.slice(1, -1);
  return { indent: match[1].length, key: match[2] ?? match[3] ?? match[4], value };
}

function auditManualDispatchBoundary(source) {
  const lines = source.split("\n");
  const issues = [];
  const jobs = lines.flatMap((line, index) => {
    const entry = parseEntry(line);
    return entry?.indent === 0 && entry.key === "jobs" && entry.value === "" ? [index] : [];
  });
  if (jobs.length !== 1) return ["CodeQL workflow must declare exactly one top-level jobs mapping."];
  const jobStarts = [];
  for (let index = jobs[0] + 1; index < lines.length; index++) {
    const entry = parseEntry(lines[index]);
    if (entry?.indent === 2 && entry.value === "") jobStarts.push({ index, name: entry.key });
  }
  const analyzeJobs = jobStarts.filter(job => job.name === "analyze");
  if (analyzeJobs.length !== 1) return ["CodeQL analyze job must exist exactly once."];
  const start = analyzeJobs[0].index;
  const next = jobStarts.find(job => job.index > start);
  const block = lines.slice(start + 1, next?.index ?? lines.length);
  const guards = block.map(parseEntry).filter(entry => entry?.indent === 4 && entry.key === "if");
  if (guards.length !== 1 ||
      guards[0].value !== "github.event_name != 'workflow_dispatch' || github.ref == 'refs/heads/main'") {
    issues.push("The write-capable CodeQL job must restrict manual dispatches to refs/heads/main.");
  }
  const permissionIndexes = block.flatMap((line, index) => {
    const entry = parseEntry(line);
    return entry?.indent === 4 && entry.key === "permissions" ? [index] : [];
  });
  if (permissionIndexes.length !== 1) {
    issues.push("The CodeQL job must declare exactly one explicit permissions mapping.");
  } else {
    const permissions = [];
    for (const line of block.slice(permissionIndexes[0] + 1)) {
      const entry = parseEntry(line);
      if (entry?.indent === 6) permissions.push([entry.key, entry.value]);
    }
    const names = permissions.map(([name]) => name);
    if (new Set(names).size !== names.length) {
      issues.push("The CodeQL job must not duplicate permission scope keys.");
    }
    permissions.sort(([a], [b]) => a.localeCompare(b));
    if (JSON.stringify(permissions) !== JSON.stringify([
      ["actions", "read"],
      ["contents", "read"],
      ["security-events", "write"]
    ])) {
      issues.push("CodeQL job permissions must remain exactly least-privilege.");
    }
  }
  const uploads = lines.map(parseEntry).filter(entry => entry?.key === "upload");
  if (uploads.length !== 1 ||
      uploads[0].value !== "\u0024{{ github.event_name != 'pull_request' || github.event.pull_request.head.repo.full_name == github.repository }}") {
    issues.push("Fork pull requests must remain excluded from privileged SARIF uploads.");
  }
  return issues;
}

const valid = "jobs:\n  analyze:\n    if: github.event_name != 'workflow_dispatch' || github.ref == 'refs/heads/main'\n    permissions:\n      actions: read\n      contents: read\n      security-events: write\n    steps:\n      - name: Analyze\n        with:\n          upload: \u0024{{ github.event_name != 'pull_request' || github.event.pull_request.head.repo.full_name == github.repository }}\n";
const fixtures = [
  { source: valid, valid: true },
  { source: valid.replace("    if: github.event_name != 'workflow_dispatch' || github.ref == 'refs/heads/main'\n", ""), valid: false },
  { source: valid.replace("    if: github.event_name != 'workflow_dispatch' || github.ref == 'refs/heads/main'", "    if: github.ref == 'refs/heads/main'"), valid: false },
  { source: valid.replace("      security-events: write", "      contents: write"), valid: false },
  { source: valid.replace("          upload:", "          'upload':"), valid: true },
  { source: valid.replace("    permissions:", "    'permissions':"), valid: true },
  { source: valid.replace("  analyze:", "  'analyze':"), valid: true },
  { source: valid.replace("          upload:", "          upload: false\n          'upload':"), valid: false },
  { source: valid.replace("      security-events: write", "      security-events: read\n      'security-events': write"), valid: false },
  { source: valid.replace("  analyze:", "  analyze:\n  'analyze':"), valid: false }
];
for (const fixture of fixtures) {
  assert.equal(auditManualDispatchBoundary(fixture.source).length === 0, fixture.valid,
    "CodeQL manual-dispatch boundary self-test failed.");
}

const source = readFileSync(".github/workflows/codeql.yml", "utf8");
const violations = auditManualDispatchBoundary(source);
assert.deepEqual(violations, [], "CodeQL manual-dispatch boundary violations found:\n" + violations.join("\n"));
console.log("CodeQL manual-dispatch boundary audit passed (quoted and unquoted keys; exact permissions; main-only manual dispatch; fork-safe SARIF upload).");
