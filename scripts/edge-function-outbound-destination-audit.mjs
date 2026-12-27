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
assert.ok(entryPoints.length >= 7, "The destination audit must discover the deployed Edge Function surface.");

function fetchTargets(source) {
  const pattern = new RegExp("\\b(?:globalThis\\s*\\.\\s*)?fetch\\s*(?:\\?\\.)?\\s*\\(\\s*(\`[^\`]*\`|\"[^\"]*\"|'[^']*'|[A-Za-z_$][\\w$]*)", "g");
  return [...source.matchAll(pattern)].map(match => match[1]);
}

function isApprovedTarget(target, source, path) {
  if (target.startsWith('"https://api.resend.com/')) return true;
  if (target === '`${supabaseUrl}/functions/v1/garden-backup`' && path.endsWith("/garden-restore/index.ts") &&
      source.includes("EXPECTED_SUPABASE_ORIGIN") && source.includes("supabaseOrigin !== EXPECTED_SUPABASE_ORIGIN")) return true;
  if (target === '`${supabaseUrl}/auth/v1/user`' ||
      target === '`${supabaseUrl}/auth/v1/token?grant_type=password`') return true;
  if (target === "api" && path.endsWith("/weekly-outdoor-weather/index.ts") &&
      source.includes('new URL("https://archive-api.open-meteo.com/v1/archive")')) return true;
  return false;
}

const fixtures = [
  { target: '"https://api.resend.com/emails"', approved: true },
  { target: '"https://api.resend.com/emails"', approved: true, source: 'fetch?.("https://api.resend.com/emails")' },
  { target: '"https://api.resend.com/emails"', approved: true, source: 'globalThis.fetch("https://api.resend.com/emails")' },
  { target: '`${supabaseUrl}/auth/v1/user`', approved: true },
  { target: '`${supabaseUrl}/functions/v1/garden-backup`', approved: true, path: "supabase/functions/garden-restore/index.ts", source: "EXPECTED_SUPABASE_ORIGIN supabaseOrigin !== EXPECTED_SUPABASE_ORIGIN" },
  { target: "api", approved: true, path: "supabase/functions/weekly-outdoor-weather/index.ts", source: 'const api = new URL("https://archive-api.open-meteo.com/v1/archive");' },
  { target: '"https://attacker.example/collect"', approved: false },
  { target: "request.url", approved: false }
];
for (const fixture of fixtures) {
  assert.equal(
    isApprovedTarget(fixture.target, fixture.source || "", fixture.path || "supabase/functions/test/index.ts"),
    fixture.approved,
    "Outbound destination allowlist self-test failed for " + fixture.target
  );
}
const optionalFetchTargets = fetchTargets('fetch?.("https://attacker.example/collect"); globalThis.fetch("https://api.resend.com/emails")');
assert.deepEqual(optionalFetchTargets, ['"https://attacker.example/collect"', '"https://api.resend.com/emails"'],
  "Optional-chained and qualified fetch calls must remain visible to the destination audit.");

let totalFetches = 0;
const failures = [];
for (const path of entryPoints) {
  const source = readFileSync(path, "utf8");
  const targets = fetchTargets(source);
  totalFetches += targets.length;
  for (const target of targets) {
    if (!isApprovedTarget(target, source, path)) {
      failures.push(path + ": unreviewed outbound fetch destination " + target);
    }
  }
}
assert.ok(totalFetches >= 6, "The destination audit must cover the known outbound request surface.");
assert.deepEqual(failures, [], "Unapproved outbound Edge Function destinations found.\\n" + failures.join("\\n"));

console.log("Edge Function outbound-destination audit passed (" + entryPoints.length +
  " handlers; " + totalFetches + " fetch calls target reviewed upstream services).");
