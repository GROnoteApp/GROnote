import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const allowedFile = ".github/workflows/generate-pwa-icon.yml";
const allowedExpression = "${{ secrets.GITHUB_TOKEN }}";
const secretPattern = /\$\{\{\s*secrets\.[A-Za-z_][A-Za-z0-9_]*\s*\}\}/g;

function inspectSecretReferences(source, file) {
  const lines = source.split("\n");
  const references = [];
  const pattern = /\$\{\{\s*secrets\.([A-Za-z_][A-Za-z0-9_]*)\s*\}\}/g;
  for (let index = 0; index < lines.length; index++) {
    for (const match of lines[index].matchAll(pattern)) {
      references.push({ index, expression: match[0], name: match[1] });
    }
  }
  if (references.length === 0) return [];
  const issues = [];
  if (references.length !== 1) {
    issues.push("must not duplicate or spread repository secret references across workflow steps.");
  }
  for (const reference of references) {
    const index = reference.index;
    const stepStart = lines.slice(0, index).lastIndexOf("      - name: Commit generated icon");
    const jobStart = lines.slice(0, Math.max(0, stepStart)).lastIndexOf("  commit-icon:");
    const allowed = file === allowedFile &&
      reference.expression === allowedExpression &&
      lines[index] === "          GH_TOKEN: ${{ secrets.GITHUB_TOKEN }}" &&
      lines[index - 1] === "        env:" &&
      lines[index + 1] === "        shell: bash" &&
      lines[index + 2] === "        run: |" &&
      stepStart >= 0 && jobStart >= 0 &&
      !lines.slice(stepStart, index).some(line => /^        uses:/.test(line));
    if (!allowed) {
      issues.push("secret " + reference.name +
        " must be scoped to the reviewed run-only PWA icon commit step's direct environment mapping.");
    }
  }
  return issues;
}

const fixtures = [
  { file: allowedFile, source: [
    "jobs:",
    "  commit-icon:",
    "    steps:",
    "      - name: Commit generated icon",
    "        env:",
    "          GH_TOKEN: ${{ secrets.GITHUB_TOKEN }}",
    "        shell: bash",
    "        run: |",
    "          git push"
  ].join("\n"), valid: true },
  { file: "workflow.yml", source: "env:\n  TOKEN: ${{ secrets.GITHUB_TOKEN }}\njobs:\n", valid: false },
  { file: "workflow.yml", source: "jobs:\n  build:\n    env:\n      TOKEN: ${{ secrets.API_KEY }}\n", valid: false },
  { file: allowedFile, source: "jobs:\n  commit-icon:\n    steps:\n      - uses: actions/checkout@0123456789012345678901234567890123456789\n        env:\n          GH_TOKEN: ${{ secrets.GITHUB_TOKEN }}\n", valid: false },
  { file: allowedFile, source: "jobs:\n  commit-icon:\n    steps:\n      - name: Commit generated icon\n        with:\n          token: ${{ secrets.GITHUB_TOKEN }}\n        run: git push\n", valid: false },
  { file: allowedFile, source: "jobs:\n  commit-icon:\n    steps:\n      - name: Commit generated icon\n        env:\n          GH_TOKEN: ${{ secrets.API_KEY }}\n        run: |\n          git push\n", valid: false },
  { file: allowedFile, source: "jobs:\n  commit-icon:\n    steps:\n      - name: Commit generated icon\n        env:\n          GH_TOKEN: ${{ secrets.GITHUB_TOKEN }}\n          OTHER: ${{ secrets.API_KEY }}\n        run: |\n          git push\n", valid: false },
  { file: allowedFile, source: "jobs:\n  commit-icon:\n    steps:\n      - name: Commit generated icon\n        env:\n          nested:\n            GH_TOKEN: ${{ secrets.GITHUB_TOKEN }}\n        run: |\n          git push\n", valid: false }
];
for (const fixture of fixtures) {
  assert.equal(inspectSecretReferences(fixture.source, fixture.file).length === 0,
    fixture.valid, "GitHub Actions secret-scope fixture failed.");
}

const root = ".github/workflows";
const files = readdirSync(root).filter(name => /\.ya?ml$/i.test(name)).sort();
assert.ok(files.length > 0, "No GitHub Actions workflow files found.");
const issues = [];
let referenceCount = 0;
for (const name of files) {
  const file = join(root, name);
  const source = readFileSync(file, "utf8");
  referenceCount += [...source.matchAll(new RegExp(secretPattern.source, "g"))].length;
  for (const issue of inspectSecretReferences(source, file)) issues.push(file + ": " + issue);
}
assert.equal(referenceCount, 1,
  "Expected exactly one reviewed workflow secret reference; review any new secret usage explicitly.");
assert.deepEqual(issues, [],
  "GitHub Actions secret exposure violations found:\n" + issues.join("\n"));
console.log("GitHub Actions secret exposure audit passed (" + files.length +
  " workflows; one repository secret, restricted to the reviewed run-only PWA icon commit step).");
