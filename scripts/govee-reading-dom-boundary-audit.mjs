import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const app = readFileSync("app.js", "utf8");
const start = app.indexOf("function isGoveeAccount()");
assert.notEqual(start, -1, "Missing Govee account boundary.");
const end = app.indexOf("function toggleMultisowFields()", start);
assert.notEqual(end, -1, "Missing end marker for Govee rendering section.");
const source = app.slice(start, end);

const accountGate = source.slice(0, source.indexOf("let goveeReadingCache"));
assert.match(accountGate, /String\(currentUser\?\.email \|\| ''\)\.trim\(\)\.toLowerCase\(\)/,
  "Govee sensor access must be scoped to the configured account identity.");

const loaderStart = source.indexOf("async function loadGoveeReading(force = false)");
const rendererStart = source.indexOf("function showGoveeReading(data)");
assert.notEqual(loaderStart, -1);
assert.notEqual(rendererStart, -1);
const loader = source.slice(loaderStart, rendererStart);
const renderer = source.slice(rendererStart);

assert.match(loader, /if \(!isGoveeAccount\(\)\) \{ panel\.textContent = ''; return; \}/,
  "Non-authorized accounts must not display cached sensor readings.");
assert.match(loader, /goveeReadingCache && Date\.now\(\) - goveeReadingFetchedAt < 3 \* 60 \* 1000/,
  "Cached readings must retain the short bounded freshness window.");
assert.match(loader, /if \(goveeReadingRequest\) return goveeReadingRequest/,
  "Concurrent sensor requests must be coalesced.");
assert.match(loader, /supabaseClient\.functions\.invoke\('govee-sensor'\)/,
  "Sensor data must continue to come through the authenticated Edge Function.");
assert.match(loader, /currentPanel\.innerHTML = '<p[^']*Govee connection: ' \+ escapeHtml\(detail\) \+ '<\/p>'/,
  "Untrusted Edge Function error details must be HTML-escaped before markup insertion.");
assert.doesNotMatch(loader, /(?:detail|error\.message|responseBody)[^;\n]*\.innerHTML|\.innerHTML[^;\n]*(?:detail|error\.message|responseBody)/,
  "Raw upstream error data must not be interpolated into HTML.");
assert.match(loader, /console\.error\('Govee sensor request failed:'\)/,
  "Sensor failures must not log raw response or error details.");

assert.match(renderer, /typeof data\.temperature === 'number' \? data\.temperature\.toFixed\(1\)/,
  "Temperature output must remain numeric-only.");
assert.match(renderer, /typeof data\.humidity === 'number' \? data\.humidity\.toFixed\(1\)/,
  "Humidity output must remain numeric-only.");
assert.match(renderer, /panel\.textContent = t \+ '\s+' \+ h/,
  "Sensor readings must be rendered as text, not HTML.");
assert.doesNotMatch(renderer, /\.innerHTML\s*=|insertAdjacentHTML\s*\(/,
  "Sensor readings must never be inserted as HTML.");

console.log("Govee reading DOM-boundary audit passed (account scope, request coalescing, escaped errors, numeric-only readings, and text rendering).");
