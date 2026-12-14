import assert from "node:assert/strict";
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { join } from "node:path";

const root = "supabase/functions";
const handlers = readdirSync(root, { withFileTypes: true })
  .filter(entry => entry.isDirectory())
  .map(entry => join(root, entry.name, "index.ts"))
  .filter(existsSync);
assert.ok(handlers.length >= 10, "Expected all deployed Edge Function handlers to be discovered.");

function imports(source) {
  return [...source.matchAll(/\b(?:import|export)\s+(?:[^"']*?\s+from\s+)?["']([^"']+)["']/g)]
    .map(match => match[1]);
}
function approvedRemoteImport(specifier) {
  if (/^https:\/\/esm\.sh\/@supabase\/supabase-js@\d+\.\d+\.\d+(?:\?.*)?$/.test(specifier)) return true;
  if (specifier === "jsr:@supabase/functions-js/edge-runtime.d.ts") return true;
  return false;
}
const fixtures = [
  ["https://esm.sh/@supabase/supabase-js@2.120.0", true],
  ["https://esm.sh/@supabase/supabase-js@2", false],
  ["https://attacker.example/module.ts", false],
  ["http://esm.sh/@supabase/supabase-js@2.120.0", false],
  ["jsr:@supabase/functions-js/edge-runtime.d.ts", true],
  ["jsr:@attacker/module", false]
];
for (const [specifier, expected] of fixtures) {
  const actual = specifier.startsWith("jsr:") || specifier.startsWith("http")
    ? approvedRemoteImport(specifier)
    : true;
  assert.equal(actual, expected, "Remote dependency import self-test failed for " + specifier);
}

let remoteCount = 0;
const failures = [];
for (const path of handlers) {
  const source = readFileSync(path, "utf8");
  for (const specifier of imports(source)) {
    if (specifier.startsWith("./") || specifier.startsWith("../")) {
      if (!/\.(?:js|ts)$/.test(specifier)) failures.push(path + ": local import must include an explicit .js or .ts extension: " + specifier);
      continue;
    }
    if (specifier.startsWith("http:") || specifier.startsWith("https:") || specifier.startsWith("jsr:")) {
      remoteCount++;
      if (!approvedRemoteImport(specifier)) failures.push(path + ": unpinned or unapproved remote dependency: " + specifier);
      continue;
    }
    failures.push(path + ": bare dependency import is not approved in a deployed Edge Function: " + specifier);
  }
}
assert.ok(remoteCount >= 10, "Expected to audit the remote dependency imports across deployed handlers.");
assert.deepEqual(failures, [], "Edge Function dependency import policy violations found.\n" + failures.join("\n"));
console.log("Edge Function dependency import audit passed (" + handlers.length + " handlers; " + remoteCount + " pinned/approved remote imports).");
