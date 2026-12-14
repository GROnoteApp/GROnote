import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// Keep the dependency supply chain on the public npm registry and require
// Subresource Integrity hashes for every package tarball in both lockfiles.
const lockfiles = [
  "package-lock.json",
  "tools/pwa-icon/package-lock.json"
];
const allowedTarballPattern = /^https:\/\/registry\.npmjs\.org\/.+\.tgz$/;
const sha512IntegrityPattern = /^sha512-[A-Za-z0-9+/]{86}==$/;

function validateLockfile(lockfile, file) {
  assert.equal(lockfile.lockfileVersion, 3,
    file + " must use the reviewed npm lockfile v3 format.");
  assert.ok(lockfile.packages && typeof lockfile.packages === "object" &&
    !Array.isArray(lockfile.packages),
  file + " must contain a package map.");
  assert.ok(Object.hasOwn(lockfile.packages, ""),
    file + " must contain root package metadata.");

  const entries = Object.entries(lockfile.packages).filter(([name]) => name !== "");
  assert.ok(entries.length > 0, file + " must contain locked dependencies.");

  for (const [name, metadata] of entries) {
    assert.ok(metadata && typeof metadata === "object" && !Array.isArray(metadata),
      file + " has invalid metadata for " + name + ".");
    assert.match(metadata.resolved || "", allowedTarballPattern,
      file + " package " + name +
      " must resolve only to an HTTPS tarball on registry.npmjs.org.");
    assert.match(metadata.integrity || "", sha512IntegrityPattern,
      file + " package " + name +
      " must have a valid SHA-512 Subresource Integrity digest.");
  }
  return entries.length;
}

const validFixture = {
  lockfileVersion: 3,
  packages: {
    "": { name: "fixture" },
    "node_modules/example": {
      version: "1.0.0",
      resolved: "https://registry.npmjs.org/example/-/example-1.0.0.tgz",
      integrity: "sha512-" + "A".repeat(86) + "=="
    }
  }
};
assert.equal(validateLockfile(validFixture, "valid fixture"), 1);
for (const [label, mutate] of [
  ["missing integrity", value => { delete value.packages["node_modules/example"].integrity; }],
  ["weak integrity", value => { value.packages["node_modules/example"].integrity = "sha1-abc="; }],
  ["HTTP registry", value => { value.packages["node_modules/example"].resolved =
    "http://registry.npmjs.org/example/-/example-1.0.0.tgz"; }],
  ["unapproved registry", value => { value.packages["node_modules/example"].resolved =
    "https://packages.example.test/example-1.0.0.tgz"; }],
  ["unsupported lockfile", value => { value.lockfileVersion = 2; }],
  ["empty dependency map", value => { value.packages = { "": { name: "fixture" } }; }]
]) {
  const fixture = structuredClone(validFixture);
  mutate(fixture);
  assert.throws(() => validateLockfile(fixture, label), undefined,
    "Lockfile audit must reject " + label + ".");
}

let packageCount = 0;
for (const file of lockfiles) {
  const lockfile = JSON.parse(readFileSync(file, "utf8"));
  packageCount += validateLockfile(lockfile, file);
}
console.log("npm lockfile integrity audit passed (" + lockfiles.length +
  " lockfiles; " + packageCount +
  " package entries; HTTPS npm registry URLs and SHA-512 integrity required).");
