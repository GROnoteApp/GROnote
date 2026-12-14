import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const lockfiles = [
  "package-lock.json",
  "tools/pwa-icon/package-lock.json"
];
const manifests = [
  "package.json",
  "tools/pwa-icon/package.json"
];
const workflowRoot = ".github/workflows";
const lifecycleHooks = new Set([
  "preinstall", "install", "postinstall", "prepare", "prepublish", "prepublishOnly"
]);

function validateManifest(manifest, file) {
  assert.ok(manifest && typeof manifest === "object" && !Array.isArray(manifest),
    file + " must contain a valid package manifest.");
  const scripts = manifest.scripts || {};
  for (const hook of lifecycleHooks) {
    assert.equal(Object.hasOwn(scripts, hook), false,
      file + " must not define the dependency lifecycle hook " + hook + ".");
  }
}

function validateLockfile(lockfile, file) {
  assert.equal(lockfile.lockfileVersion, 3,
    file + " must use npm lockfile v3.");
  assert.ok(lockfile.packages && typeof lockfile.packages === "object",
    file + " must contain package metadata.");
  const entries = Object.entries(lockfile.packages).filter(([name]) => name !== "");
  assert.ok(entries.length > 0, file + " must contain locked dependencies.");

  const lifecyclePackages = [];
  for (const [name, metadata] of entries) {
    if (metadata.hasInstallScript !== true) continue;
    lifecyclePackages.push(name);
    // fsevents is an optional, macOS-only dependency of the root build toolchain.
    // CI always installs with --ignore-scripts, so its install hook is never run.
    assert.equal(file, "package-lock.json",
      file + " contains an unreviewed package lifecycle script.");
    assert.equal(name, "node_modules/fsevents",
      file + " contains an unreviewed package lifecycle script: " + name + ".");
    assert.equal(metadata.optional, true,
      "The reviewed fsevents dependency must remain optional.");
    assert.ok(Array.isArray(metadata.os) && metadata.os.length === 1 &&
      metadata.os[0] === "darwin",
    "The reviewed fsevents dependency must remain restricted to macOS.");
  }
  return lifecyclePackages;
}

function validateWorkflowInstallCommands(source, file) {
  const lines = source.split("\n");
  let installCount = 0;
  for (let index = 0; index < lines.length; index++) {
    const line = lines[index];
    if (/\bnpm\s+(?:install|i)\b/.test(line)) {
      assert.fail(file + ":" + (index + 1) +
        " must use a locked npm ci installation, not npm install.");
    }
    if (!/\bnpm\s+ci\b/.test(line)) continue;
    installCount++;
    assert.match(line, /(?:^|\s)--ignore-scripts(?:\s|$)/,
      file + ":" + (index + 1) +
      " must pass --ignore-scripts to npm ci so dependency lifecycle hooks cannot execute.");
  }
  return installCount;
}

// Self-tests cover unsafe package hooks and workflow installation commands.
const safeWorkflow = "run: npm ci --ignore-scripts --no-audit";
assert.equal(validateWorkflowInstallCommands(safeWorkflow, "safe fixture"), 1);
assert.throws(() => validateWorkflowInstallCommands(
  "run: npm ci --no-audit", "unsafe fixture"));
assert.throws(() => validateWorkflowInstallCommands(
  "run: npm install --ignore-scripts", "mutable fixture"));

const safeLockfile = {
  lockfileVersion: 3,
  packages: {
    "": {},
    "node_modules/fsevents": {
      hasInstallScript: true,
      optional: true,
      os: ["darwin"]
    }
  }
};
assert.deepEqual(validateLockfile(safeLockfile, "package-lock.json"),
  ["node_modules/fsevents"]);
const unsafeLockfile = structuredClone(safeLockfile);
unsafeLockfile.packages["node_modules/other"] = {
  hasInstallScript: true,
  optional: true,
  os: ["linux"]
};
assert.throws(() => validateLockfile(unsafeLockfile, "package-lock.json"));
const nonOptionalFsevents = structuredClone(safeLockfile);
nonOptionalFsevents.packages["node_modules/fsevents"].optional = false;
assert.throws(() => validateLockfile(nonOptionalFsevents, "package-lock.json"));

for (const file of manifests) {
  validateManifest(JSON.parse(readFileSync(file, "utf8")), file);
}

let lifecyclePackageCount = 0;
for (const file of lockfiles) {
  lifecyclePackageCount += validateLockfile(
    JSON.parse(readFileSync(file, "utf8")), file).length;
}

const workflows = readdirSync(workflowRoot)
  .filter(name => /\.ya?ml$/i.test(name))
  .sort();
assert.ok(workflows.length > 0, "No GitHub Actions workflows were found.");
let installCommandCount = 0;
for (const file of workflows) {
  installCommandCount += validateWorkflowInstallCommands(
    readFileSync(join(workflowRoot, file), "utf8"),
    join(workflowRoot, file));
}
assert.ok(installCommandCount > 0,
  "No npm ci commands were found; lifecycle-script protection cannot silently pass.");

console.log("npm lifecycle-script audit passed (" + manifests.length +
  " manifests; " + lockfiles.length + " lockfiles; " +
  lifecyclePackageCount + " reviewed optional lifecycle package; " +
  installCommandCount + " npm ci commands all use --ignore-scripts).");
