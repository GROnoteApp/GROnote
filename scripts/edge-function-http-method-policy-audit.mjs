import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

function hasPostOnlyGuard(source) {
  const guard = /if\s*\(\s*req\.method\s*!==\s*["']POST["']\s*\)/g;
  for (const match of source.matchAll(guard)) {
    const following = source.slice(match.index, match.index + 500);
    if (/\b405\b/.test(following)) return true;
  }
  return false;
}

function hasOptionsPreflight(source) {
  return /if\s*\(\s*req\.method\s*===\s*["']OPTIONS["']\s*\)/.test(source) &&
    /["']Access-Control-Allow-Methods["']\s*:\s*["'][^"']*OPTIONS[^"']*["']/.test(source);
}

const fixtures = [
  { source: 'if (req.method !== "POST") return reply({}, 405);', post: true, options: false },
  { source: 'if (req.method !== "POST") { return reply({}, 405); }', post: true, options: false },
  { source: 'if (req.method === "OPTIONS") return new Response("ok"); const methods = { "Access-Control-Allow-Methods": "POST, OPTIONS" };', post: false, options: true },
  { source: 'if (req.method !== "POST") return reply({}, 200);', post: false, options: false },
  { source: 'const methods = { "Access-Control-Allow-Methods": "POST" };', post: false, options: false }
];
for (const fixture of fixtures) {
  assert.equal(hasPostOnlyGuard(fixture.source), fixture.post, "POST-only method guard self-test failed.");
  assert.equal(hasOptionsPreflight(fixture.source), fixture.options, "OPTIONS preflight self-test failed.");
}

const functionsRoot = "supabase/functions";
const endpoints = readdirSync(functionsRoot, { withFileTypes: true })
  .filter(entry => entry.isDirectory())
  .map(entry => join(functionsRoot, entry.name, "index.ts"))
  .filter(existsSync)
  .sort();
assert.ok(endpoints.length > 0, "Edge Function entry points must be discovered.");

for (const path of endpoints) {
  const source = readFileSync(path, "utf8");
  assert.ok(hasPostOnlyGuard(source),
    path + " must reject every method other than POST with HTTP 405.");
  const browserFacing = /["']Access-Control-Allow-Methods["']/.test(source);
  if (browserFacing) {
    assert.ok(hasOptionsPreflight(source),
      path + " advertises OPTIONS in CORS and must implement an OPTIONS preflight response.");
  } else {
    assert.doesNotMatch(source, /if\s*\(\s*req\.method\s*===\s*["']OPTIONS["']\s*\)/,
      path + " is server-only and must not expose an OPTIONS preflight handler.");
  }
}

console.log("Edge Function HTTP method policy audit passed (" + endpoints.length +
  " entry points enforce POST-only handling; browser-facing endpoints implement explicit OPTIONS preflight).");
