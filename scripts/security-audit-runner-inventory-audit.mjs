import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const runner = readFileSync("scripts/run-security-audits.mjs", "utf8");
function registeredAudits(source) {
  return [...source.matchAll(/^\s*"(scripts\/[^"]+-audit\.mjs)",?\s*$/gm)].map(match => match[1]);
}
function inventoryFailures(discovered, registered) {
  const failures = [];
  const discoveredSet = new Set(discovered);
  const registeredSet = new Set(registered);
  if (registered.length !== registeredSet.size) failures.push("duplicate registered audit");
  for (const path of discoveredSet) if (!registeredSet.has(path)) failures.push("unregistered audit: " + path);
  for (const path of registeredSet) if (!discoveredSet.has(path)) failures.push("stale audit registration: " + path);
  return failures.sort();
}
const discovered = readdirSync("scripts", { withFileTypes: true })
  .filter(entry => entry.isFile() && entry.name.endsWith("-audit.mjs"))
  .map(entry => join("scripts", entry.name)).sort();
const registered = registeredAudits(runner);
assert.ok(discovered.length >= 50, "The audit inventory must cover the established security audit suite.");
assert.deepEqual(inventoryFailures(discovered, registered), [],
  "Every security audit script must be registered exactly once in the concurrent runner.");
const fixtures = [
  { discovered: ["scripts/a-audit.mjs"], registered: ["scripts/a-audit.mjs"], valid: true },
  { discovered: ["scripts/a-audit.mjs", "scripts/b-audit.mjs"], registered: ["scripts/a-audit.mjs"], valid: false },
  { discovered: ["scripts/a-audit.mjs"], registered: ["scripts/a-audit.mjs", "scripts/a-audit.mjs"], valid: false },
  { discovered: ["scripts/a-audit.mjs"], registered: ["scripts/a-audit.mjs", "scripts/removed-audit.mjs"], valid: false }
];
for (const fixture of fixtures) {
  assert.equal(inventoryFailures(fixture.discovered, fixture.registered).length === 0, fixture.valid,
    "Audit inventory regression fixture failed.");
}
console.log("Security audit runner inventory passed (" + discovered.length + " audit scripts registered exactly once).");
