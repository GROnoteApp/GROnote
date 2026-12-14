import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

function inspectArtifactStep(kind, block) {
  const value = key => {
    const match = block.match(new RegExp("^\\s*" + key + ":\\s*([^\\s#]+)", "m"));
    return match?.[1];
  };
  const violations = [];
  const name = value("name");
  const path = value("path");

  if (!name) violations.push("must declare an explicit artifact name");
  if (!path) violations.push("must declare an explicit artifact path");

  if (kind === "upload") {
    const retention = Number(value("retention-days"));
    if (value("if-no-files-found") !== "error") {
      violations.push("must set if-no-files-found: error");
    }
    if (!Number.isInteger(retention) || retention < 1 || retention > 7) {
      violations.push("must set retention-days between 1 and 7");
    }
  } else {
    if (value("pattern")) violations.push("must download a named artifact, not a wildcard pattern");
    if (value("merge-multiple") === "true") {
      violations.push("must not merge multiple artifacts into one directory");
    }
  }
  return { name, violations };
}

const fixtures = [
  {
    kind: "upload",
    block: "with:\\n  name: build-output\\n  path: dist\\n  if-no-files-found: error\\n  retention-days: 1",
    valid: true
  },
  {
    kind: "upload",
    block: "with:\\n  name: build-output\\n  path: dist\\n  if-no-files-found: warn\\n  retention-days: 30",
    valid: false
  },
  {
    kind: "download",
    block: "with:\\n  name: build-output\\n  path: ./dist",
    valid: true
  },
  {
    kind: "download",
    block: "with:\\n  pattern: '*'\\n  path: .\\n  merge-multiple: true",
    valid: false
  }
];
for (const fixture of fixtures) {
  assert.equal(inspectArtifactStep(fixture.kind, fixture.block).violations.length === 0,
    fixture.valid, "GitHub Actions artifact policy self-test failed.");
}

const workflowRoot = ".github/workflows";
const workflowFiles = readdirSync(workflowRoot)
  .filter(name => /\\.ya?ml$/i.test(name))
  .sort();
const uploads = new Set();
const downloads = new Set();
const violations = [];
let uploadCount = 0;
let downloadCount = 0;

for (const file of workflowFiles) {
  const path = join(workflowRoot, file);
  const lines = readFileSync(path, "utf8").split("\\n");
  for (let index = 0; index < lines.length; index++) {
    const match = lines[index].match(/^(\\s*)-\\s*uses:\\s*actions\\/(upload|download)-artifact@/i);
    if (!match) continue;

    const kind = match[2].toLowerCase();
    const indent = match[1].length;
    let end = index + 1;
    while (end < lines.length) {
      const line = lines[end];
      if (line.trim() && line.match(/^ */)[0].length <= indent && /^\\s*-\\s/.test(line)) break;
      end++;
    }
    const block = lines.slice(index + 1, end).join("\\n");
    const result = inspectArtifactStep(kind, block);
    const location = path + ":" + (index + 1);
    for (const issue of result.violations) violations.push(location + " " + issue + ".");
    if (result.name) (kind === "upload" ? uploads : downloads).add(result.name);
    if (kind === "upload") uploadCount++;
    else downloadCount++;
  }
}

for (const name of downloads) {
  if (!uploads.has(name)) violations.push("Artifact download has no matching upload in the workflow set: " + name + ".");
}
assert.ok(workflowFiles.length > 0, "No GitHub Actions workflow files were found.");
assert.ok(uploadCount > 0, "No artifact uploads were found; audit cannot silently pass an empty set.");
assert.ok(downloadCount > 0, "No artifact downloads were found; audit cannot silently pass an empty set.");
assert.deepEqual(violations, [],
  "GitHub Actions artifact boundary violations were found.\\n" + violations.join("\\n"));

console.log("GitHub Actions artifact boundary audit passed (" +
  uploadCount + " uploads; " + downloadCount + " downloads; " +
  uploads.size + " named artifacts).");
