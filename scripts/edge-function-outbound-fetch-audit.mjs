import assert from "node:assert/strict";
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { join } from "node:path";

const functionsRoot = "supabase/functions";
const directories = readdirSync(functionsRoot, { withFileTypes: true })
  .filter(entry => entry.isDirectory())
  .map(entry => entry.name)
  .sort();
const entryPoints = directories
  .map(name => join(functionsRoot, name, "index.ts"))
  .filter(path => existsSync(path));
assert.ok(entryPoints.length >= 8, "The outbound-fetch audit must discover the deployed Edge Function surface.");

function inspectFetchCalls(source) {
  const violations = [];
  const matches = [...source.matchAll(/\bfetch\s*\(/g)];
  for (const match of matches) {
    const start = match.index;
    // Fetch options are authored immediately after the URL argument. Inspect a
    // bounded window so the audit cannot accidentally match a later request.
    const callWindow = source.slice(start, Math.min(source.length, start + 1200));
    const optionsStart = callWindow.indexOf("{");
    const optionsEnd = callWindow.indexOf("}", optionsStart + 1);
    const options = optionsStart >= 0
      ? callWindow.slice(optionsStart, optionsEnd >= 0 ? optionsEnd + 1 : undefined)
      : "";
    const line = source.slice(0, start).split("\n").length;
    if (!options.includes('redirect: "error"') && !options.includes("redirect: 'error'")) {
      violations.push("line " + line + ": fetch must reject redirects explicitly");
    }
    if (!/signal:\s*AbortSignal\.timeout\(\s*[A-Z0-9_]+\s*\)/.test(options)) {
      violations.push("line " + line + ": fetch must use an explicit AbortSignal timeout constant");
    }
  }
  return { count: matches.length, violations };
}

const fixtures = [
  { source: 'fetch("https://example.test", { redirect: "error", signal: AbortSignal.timeout(TIMEOUT_MS) })', valid: true },
  { source: 'fetch("https://example.test", { signal: AbortSignal.timeout(TIMEOUT_MS) })', valid: false },
  { source: 'fetch("https://example.test", { redirect: "follow", signal: AbortSignal.timeout(TIMEOUT_MS) })', valid: false },
  { source: 'fetch("https://example.test")', valid: false }
];
for (const fixture of fixtures) {
  const result = inspectFetchCalls(fixture.source);
  assert.equal(result.violations.length === 0, fixture.valid, "Outbound fetch boundary self-test failed.");
}

let totalFetches = 0;
const failures = [];
for (const path of entryPoints) {
  const result = inspectFetchCalls(readFileSync(path, "utf8"));
  totalFetches += result.count;
  for (const violation of result.violations) failures.push(path + ": " + violation);
}
assert.ok(totalFetches >= 8, "The outbound-fetch audit must cover the expected external request surface.");
assert.deepEqual(failures, [], "Unsafe outbound Edge Function fetches found.\n" + failures.join("\n"));

console.log("Edge Function outbound-fetch boundary audit passed (" + entryPoints.length +
  " handlers; " + totalFetches + " fetch calls use redirect rejection and explicit timeouts).");
