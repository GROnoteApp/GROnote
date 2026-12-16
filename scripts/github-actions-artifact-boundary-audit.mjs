import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

function readWithInputValues(block, key, actionIndent, violations) {
  const lines = block.split("\n");
  const withBlocks = lines.flatMap((line, index) => {
    const match = line.match(/^(\s*)(?:"with"|'with'|with):\s*(.*?)\s*$/);
    return match && match[1].length === actionIndent ? [{ index, value: match[2] }] : [];
  });
  if (withBlocks.length !== 1 || withBlocks[0].value !== "") {
    violations.push("must declare exactly one direct with input mapping");
    return [];
  }
  const values = [];
  for (let index = withBlocks[0].index + 1; index < lines.length; index++) {
    const line = lines[index];
    if (!line.trim() || /^\s*#/.test(line)) continue;
    const match = line.match(/^(\s*)(?:"([^"]+)"|'([^']+)'|([A-Za-z-]+)):\s*(.*?)\s*$/);
    if (!match) continue;
    const indent = match[1].length;
    if (indent <= actionIndent) break;
    if (indent !== actionIndent + 2) continue;
    if ((match[2] ?? match[3] ?? match[4]) !== key) continue;
    let value = match[5].trim();
    if ((value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'"))) value = value.slice(1, -1);
    else value = value.replace(/\s+#.*$/, "").trim();
    values.push(value);
  }
  return values;
}
function parseArtifactActionLine(line) {
  const match = line.match(/^(\s*)-?\s*(?:"uses"|'uses'|uses):\s*(?:"([^"]+)"|'([^']+)'|([^\s#]+))(?:\s+#.*)?$/i);
  if (!match) return null;
  const reference = match[2] ?? match[3] ?? match[4];
  const action = reference.match(/^actions\/(upload|download)-artifact@/i);
  return action ? { indent: match[1].length, kind: action[1].toLowerCase() } : null;
}

function inspectArtifactStep(kind, block, actionIndent = 0) {
  const violations = [];
  const value = key => {
    const values = readWithInputValues(block, key, actionIndent, violations);
    if (values.length > 1) violations.push("must not duplicate the " + key + " input");
    return values.length === 1 ? values[0] : undefined;
  };
  const name = value("name");
  const path = value("path");
  if (!name) violations.push("must declare an explicit artifact name");
  if (!path) violations.push("must declare an explicit artifact path");

  if (kind === "upload") {
    const retention = Number(value("retention-days"));
    if (value("if-no-files-found") !== "error") violations.push("must set if-no-files-found: error");
    if (!Number.isInteger(retention) || retention < 1 || retention > 7) {
      violations.push("must set retention-days between 1 and 7");
    }
  } else {
    if (value("pattern")) violations.push("must download a named artifact, not a wildcard pattern");
    if (value("merge-multiple") === "true") violations.push("must not merge multiple artifacts into one directory");
  }
  return { name, violations };
}
function inspectWorkflowArtifactLinks(uploads, downloads) {
  const violations = [];
  const uploadNames = new Set();
  for (const name of uploads) {
    if (uploadNames.has(name)) violations.push("declares duplicate artifact upload name: " + name);
    uploadNames.add(name);
  }
  for (const name of downloads) {
    if (!uploadNames.has(name)) {
      violations.push("downloads artifact without an upload in the same workflow: " + name);
    }
  }
  return violations;
}

const actionLineFixtures = [
  { line: "        uses: actions/upload-artifact@abcdef", kind: "upload" },
  { line: '        "uses": "actions/download-artifact@abcdef"', kind: "download" },
  { line: "        'uses': 'actions/upload-artifact@abcdef'", kind: "upload" },
  { line: "        run: actions/upload-artifact@abcdef", kind: null }
];
for (const fixture of actionLineFixtures) {
  assert.equal(parseArtifactActionLine(fixture.line)?.kind ?? null, fixture.kind,
    "Quoted or unquoted artifact action declaration fixture failed.");
}

const fixtures = [
  { kind: "upload", block: "with:\n  name: build-output\n  path: dist\n  if-no-files-found: error\n  retention-days: 1", valid: true },
  { kind: "upload", block: "with:\n  name: first\n  'name': second\n  path: dist\n  if-no-files-found: error\n  retention-days: 1", valid: false },
  { kind: "upload", block: 'with:\n  "name": "build-output"\n  \'path\': \'dist\'\n  "if-no-files-found": "error"\n  \'retention-days\': "1"', valid: true },
  { kind: "upload", block: "env:\n  name: build-output\nwith:\n  path: dist\n  if-no-files-found: error\n  retention-days: 1", valid: false },
  { kind: "upload", block: "with:\n  nested:\n    name: build-output\n  path: dist\n  if-no-files-found: error\n  retention-days: 1", valid: false },
  { kind: "upload", block: "with:\n  name: build-output\nwith:\n  path: dist\n  if-no-files-found: error\n  retention-days: 1", valid: false },
  { kind: "upload", block: "with:\n  name: build-output\n  path: dist\n  if-no-files-found: warn\n  retention-days: 30", valid: false },
  { kind: "download", block: "with:\n  name: build-output\n  path: ./dist", valid: true },
  { kind: "download", block: "with:\n  pattern: '*'\n  path: .\n  merge-multiple: true", valid: false }
];
for (const fixture of fixtures) {
  assert.equal(inspectArtifactStep(fixture.kind, fixture.block).violations.length === 0,
    fixture.valid, "GitHub Actions artifact policy self-test failed.");
}

const linkFixtures = [
  { uploads: ["release-bundle"], downloads: ["release-bundle"], valid: true },
  { uploads: ["release-bundle"], downloads: ["unrelated-workflow-artifact"], valid: false },
  { uploads: ["same", "same"], downloads: ["same"], valid: false },
  { uploads: [], downloads: ["orphan"], valid: false }
];
for (const fixture of linkFixtures) {
  assert.equal(inspectWorkflowArtifactLinks(fixture.uploads, fixture.downloads).length === 0,
    fixture.valid, "GitHub Actions per-workflow artifact linkage self-test failed.");
}

const workflowRoot = ".github/workflows";
const workflowFiles = readdirSync(workflowRoot).filter(name => /\.ya?ml$/i.test(name)).sort();
const violations = [];
let uploadCount = 0;
let downloadCount = 0;
let namedArtifactCount = 0;

for (const file of workflowFiles) {
  const path = join(workflowRoot, file);
  const lines = readFileSync(path, "utf8").split("\n");
  const workflowUploads = [];
  const workflowDownloads = [];

  for (let index = 0; index < lines.length; index++) {
    const match = parseArtifactActionLine(lines[index]);
    if (!match) continue;

    const kind = match.kind;
    const indent = match.indent;
    let end = index + 1;
    while (end < lines.length) {
      const line = lines[end];
      if (line.trim() && line.match(/^ */)[0].length <= indent && /^\s*-\s/.test(line)) break;
      end++;
    }
    const block = lines.slice(index + 1, end).join("\n");
    const result = inspectArtifactStep(kind, block, indent);
    const location = path + ":" + (index + 1);
    for (const issue of result.violations) violations.push(location + " " + issue + ".");
    if (result.name) {
      (kind === "upload" ? workflowUploads : workflowDownloads).push(result.name);
    }
    if (kind === "upload") uploadCount++;
    else downloadCount++;
  }

  namedArtifactCount += new Set(workflowUploads).size;
  for (const issue of inspectWorkflowArtifactLinks(workflowUploads, workflowDownloads)) {
    violations.push(path + " " + issue + ".");
  }
}

assert.ok(workflowFiles.length > 0, "No GitHub Actions workflow files were found.");
assert.ok(uploadCount > 0, "No artifact uploads were found; audit cannot silently pass an empty set.");
assert.ok(downloadCount > 0, "No artifact downloads were found; audit cannot silently pass an empty set.");
assert.deepEqual(violations, [],
  "GitHub Actions artifact boundary violations were found.\n" + violations.join("\n"));

console.log("GitHub Actions artifact boundary audit passed (" +
  uploadCount + " uploads; " + downloadCount + " downloads; " +
  namedArtifactCount + " workflow-local artifact names; upload/download links validated per workflow).");
