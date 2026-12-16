import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const browserFunctions = new Set(["admin-users", "govee-sensor", "send-app-feedback", "send-welcome-email", "username-login", "username-password-reset"]);
const serverOnlyFunctions = new Set(["govee-sensor-sampler", "send-feed-reminders", "weekly-govee-summary", "weekly-outdoor-weather"]);
const approvedOrigin = "https://gronote.pages.dev";

function hasExactBrowserOrigin(source) {
  return source.includes('const allowedOrigin = "' + approvedOrigin + '"') ||
    source.includes('const allowedOrigins = new Set(["' + approvedOrigin + '"])');
}
function hasBrowserOriginGuard(source) {
  return (/\b(?:requestOrigin|origin)\s*&&?\s*(?:requestOrigin|origin)\s*!==\s*allowedOrigin/.test(source) ||
    /allowedOrigins\.has\(\s*(?:requestOrigin|origin)\s*\)/.test(source));
}
function hasMinimalBrowserCorsHeaders(source) {
  return /["']Access-Control-Allow-Headers["']\\s*:\\s*["']authorization, x-client-info, apikey, content-type["']/.test(source) &&
    /["']Vary["']\\s*:\\s*["']Origin["']/.test(source) &&
    !/["']Access-Control-Allow-Credentials["']\\s*:/.test(source);
}
function isBrowserCorsSafe(source) {
  return !/["']Access-Control-Allow-Origin["']\\s*:\\s*["']\\*["']/.test(source) &&
    hasExactBrowserOrigin(source) && hasBrowserOriginGuard(source) &&
    hasMinimalBrowserCorsHeaders(source);
}
function isServerOnlyCorsSafe(source) {
  return !/Access-Control-Allow-Origin/.test(source) &&
    /req\.headers\.has\(\s*["']Origin["']\s*\)/.test(source);
}

const safeBrowserCors = 'const allowedOrigin = "https://gronote.pages.dev"; if (requestOrigin && requestOrigin !== allowedOrigin) return forbidden(); const cors = { "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type", "Vary": "Origin" };';
const fixtures = [
  { kind: "browser", source: safeBrowserCors, safe: true },
  { kind: "browser", source: safeBrowserCors.replace('"https://gronote.pages.dev"', '"*"'), safe: false },
  { kind: "browser", source: safeBrowserCors.replace('"https://gronote.pages.dev"', '"https://attacker.example"'), safe: false },
  { kind: "browser", source: safeBrowserCors.replace('"authorization, x-client-info, apikey, content-type"', '"*"'), safe: false },
  { kind: "browser", source: safeBrowserCors.replace('"Vary": "Origin"', '"Access-Control-Allow-Credentials": "true"'), safe: false },
  { kind: "browser", source: safeBrowserCors.replace('"Vary": "Origin"', '"Vary": "Accept-Encoding"'), safe: false },
  { kind: "server", source: 'if (req.headers.has("Origin")) return forbidden();', safe: true },
  { kind: "server", source: 'const headers = { "Access-Control-Allow-Origin": "*" };', safe: false }
];
for (const fixture of fixtures) {
  const safe = fixture.kind === "browser" ? isBrowserCorsSafe(fixture.source) : isServerOnlyCorsSafe(fixture.source);
  assert.equal(safe, fixture.safe, "Edge Function CORS boundary self-test failed.");
}

const functionsRoot = "supabase/functions";
const discoveredFunctions = readdirSync(functionsRoot, { withFileTypes: true })
  .filter(entry => entry.isDirectory())
  .map(entry => entry.name)
  .filter(name => existsSync(join(functionsRoot, name, "index.ts")))
  .sort();
const classifiedFunctions = [...browserFunctions, ...serverOnlyFunctions].sort();
assert.equal(new Set(classifiedFunctions).size, classifiedFunctions.length,
  "Every Edge Function must belong to exactly one CORS policy class; duplicate classifications fail closed.");
assert.deepEqual(classifiedFunctions, discoveredFunctions,
  "Every discovered Edge Function entry point must be explicitly classified as browser-facing or server-only; new or removed functions require CORS policy review.");

for (const name of browserFunctions) {
  const path = join(functionsRoot, name, "index.ts");
  const source = readFileSync(path, "utf8");
  assert.ok(isBrowserCorsSafe(source), path + " must enforce the exact GROnote browser origin, allow only the reviewed request headers, vary on Origin, and never enable credentialed CORS.");
}
for (const name of serverOnlyFunctions) {
  const path = join(functionsRoot, name, "index.ts");
  const source = readFileSync(path, "utf8");
  assert.ok(isServerOnlyCorsSafe(source), path + " must reject browser Origin headers and must not advertise CORS.");
}
console.log("Edge Function CORS boundary audit passed (" + browserFunctions.size +
  " browser endpoints restricted to " + approvedOrigin + " with minimal non-credentialed headers; " + serverOnlyFunctions.size +
  " server-only endpoints reject browser origins; all " + discoveredFunctions.length +
  " discovered entry points are classified).");
