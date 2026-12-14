import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const browserFunctions = ["admin-users", "govee-sensor", "send-app-feedback", "send-welcome-email", "username-login", "username-password-reset"];
const serverOnlyFunctions = ["govee-sensor-sampler", "send-feed-reminders", "weekly-govee-summary", "weekly-outdoor-weather"];
const approvedOrigin = "https://gronote.pages.dev";

function hasExactBrowserOrigin(source) {
  return source.includes('const allowedOrigin = "' + approvedOrigin + '"') ||
    source.includes('const allowedOrigins = new Set(["' + approvedOrigin + '"])');
}
function hasBrowserOriginGuard(source) {
  return (/\b(?:requestOrigin|origin)\s*&&?\s*(?:requestOrigin|origin)\s*!==\s*allowedOrigin/.test(source) ||
    /allowedOrigins\.has\(\s*(?:requestOrigin|origin)\s*\)/.test(source));
}
function isBrowserCorsSafe(source) {
  return !/["']Access-Control-Allow-Origin["']\s*:\s*["']\*["']/.test(source) &&
    hasExactBrowserOrigin(source) && hasBrowserOriginGuard(source);
}
function isServerOnlyCorsSafe(source) {
  return !/Access-Control-Allow-Origin/.test(source) &&
    /req\.headers\.has\(\s*["']Origin["']\s*\)/.test(source);
}

const fixtures = [
  { kind: "browser", source: 'const allowedOrigin = "https://gronote.pages.dev"; if (requestOrigin && requestOrigin !== allowedOrigin) return forbidden();', safe: true },
  { kind: "browser", source: 'const allowedOrigin = "*";', safe: false },
  { kind: "browser", source: 'const allowedOrigin = "https://attacker.example"; if (origin !== allowedOrigin) return forbidden();', safe: false },
  { kind: "server", source: 'if (req.headers.has("Origin")) return forbidden();', safe: true },
  { kind: "server", source: 'const headers = { "Access-Control-Allow-Origin": "*" };', safe: false }
];
for (const fixture of fixtures) {
  const safe = fixture.kind === "browser" ? isBrowserCorsSafe(fixture.source) : isServerOnlyCorsSafe(fixture.source);
  assert.equal(safe, fixture.safe, "Edge Function CORS boundary self-test failed.");
}
for (const name of browserFunctions) {
  const path = join("supabase/functions", name, "index.ts");
  const source = readFileSync(path, "utf8");
  assert.ok(isBrowserCorsSafe(source), path + " must enforce the exact GROnote browser origin and never use wildcard CORS.");
}
for (const name of serverOnlyFunctions) {
  const path = join("supabase/functions", name, "index.ts");
  const source = readFileSync(path, "utf8");
  assert.ok(isServerOnlyCorsSafe(source), path + " must reject browser Origin headers and must not advertise CORS.");
}
console.log("Edge Function CORS boundary audit passed (" + browserFunctions.length +
  " browser endpoints restricted to " + approvedOrigin + "; " + serverOnlyFunctions.length +
  " server-only endpoints reject browser origins).");
