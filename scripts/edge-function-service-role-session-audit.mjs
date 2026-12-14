import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";

const root = "supabase/functions";
const entries = readdirSync(root, { withFileTypes: true })
  .filter(entry => entry.isDirectory())
  .map(entry => join(root, entry.name, "index.ts"))
  .filter(path => existsSync(path))
  .sort();

let checked = 0;
for (const path of entries) {
  const source = readFileSync(path, "utf8");
  if (!source.includes('Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")')) continue;

  const calls = [...source.matchAll(/createClient\\([\\s\\S]*?\\);/g)].map(match => match[0]);
  const privilegedCalls = calls.filter(call => {
    const args = call.match(/^createClient\\(\\s*[^,]+,\\s*([A-Za-z_$][\\w$]*)/s);
    return args && /^(?:service|serviceKey|serviceRoleKey)$/.test(args[1]);
  });
  assert.ok(privilegedCalls.length > 0,
    path + " must expose each service-role client construction to the session-isolation audit.");

  for (const call of privilegedCalls) {
    checked++;
    assert.match(call, /auth\\s*:\\s*\\{[^}]*persistSession\\s*:\\s*false/,
      path + " must disable session persistence on every service-role Supabase client.");
    assert.match(call, /auth\\s*:\\s*\\{[^}]*autoRefreshToken\\s*:\\s*false/,
      path + " must disable automatic token refresh on every service-role Supabase client.");
  }
}

assert.ok(checked >= 10,
  "The service-role client audit must cover every current privileged Edge Function client (found " + checked + ").");

const fixtures = [
  { source: 'createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } });', safe: true },
  { source: 'createClient(url, serviceKey, { auth: { persistSession: false } });', safe: false },
  { source: 'createClient(url, serviceKey);', safe: false },
  { source: 'createClient(url, serviceKey, { auth: { persistSession: true, autoRefreshToken: false } });', safe: false }
];
for (const fixture of fixtures) {
  const call = fixture.source;
  const safe = /auth\\s*:\\s*\\{[^}]*persistSession\\s*:\\s*false/.test(call) &&
    /auth\\s*:\\s*\\{[^}]*autoRefreshToken\\s*:\\s*false/.test(call);
  assert.equal(safe, fixture.safe, "Service-role client session-isolation self-test failed.");
}

console.log("Service-role Supabase client session-isolation audit passed (" + checked + " privileged clients across " + entries.length + " discovered Edge Functions).");
